"""Weekly shortfall, HR attendance edits and HR-employee attendance queries."""
from datetime import date, datetime, timedelta

from flask import Blueprint, g, jsonify, request

from attendance_rules import (
    balance_year_for_leave,
    build_day_payload,
    find_leave_for_day,
    find_wfh_for_day,
    future_year_leave_error,
    leave_balances,
    load_month_context,
    month_bounds,
    approved_full_day_leave,
)
from auth import require_auth, require_hr
from db import db_cursor

attendance = Blueprint("attendance", __name__, url_prefix="/api")


def day_label(value):
    return value.strftime("%a %d %b").replace(" 0", " ")


def hours(value):
    return f"{round(value, 1):g}h"


def settings(cursor):
    cursor.execute("SELECT setting_key, value FROM attendance_settings")
    values = {row["setting_key"]: float(row["value"]) for row in cursor.fetchall()}
    values["full_day"] = values["day_total_hours"] - values["break_hours"]
    return values


def chosen_month():
    try:
        year, month = (int(part) for part in (request.args.get("month") or "").split("-"))
        return month_bounds(year, month)
    except ValueError:
        return month_bounds(date.today().year, date.today().month)


def completed_weeks(start, end):
    """Mondays of the weeks whose Friday falls in the month and is already over."""
    friday = start + timedelta(days=(4 - start.weekday()) % 7)
    weeks = []
    while friday <= end and friday < date.today():
        weeks.append(friday - timedelta(days=4))
        friday += timedelta(days=7)
    return weeks


def worked_between(rules, start, end):
    """Hours between two times, less the break once more than half a day was spent."""
    if not start or not end:
        return 0.0
    seconds = (end - start).total_seconds()
    span = max(seconds, 0) / 3600
    return span - rules["break_hours"] if span > rules["day_total_hours"] / 2 else span


def grouped(cursor, sql, params):
    cursor.execute(sql, params)
    result = {}
    for row in cursor.fetchall():
        result.setdefault(row["employee_id"], []).append(row)
    return result


def load_records(cursor, first, last):
    """Everything that can count towards hours between two dates, for all employees."""
    punches = grouped(cursor, "SELECT * FROM attendance_days WHERE work_date BETWEEN %s AND %s", (first, last))
    overlapping = "status IN ('Pending', 'Approved') AND start_date <= %s AND end_date >= %s"
    leaves = grouped(cursor, f"SELECT * FROM leaves_data WHERE {overlapping}", (last, first))
    wfh = grouped(cursor, f"SELECT * FROM wfh_requests WHERE {overlapping}", (last, first))
    corrections = grouped(
        cursor,
        "SELECT * FROM attendance_corrections WHERE status IN ('Pending', 'Approved') AND work_date BETWEEN %s AND %s",
        (first, last),
    )
    cursor.execute("SELECT holiday_date, name FROM holidays WHERE holiday_date BETWEEN %s AND %s", (first, last))
    holidays = {row["holiday_date"]: row["name"] for row in cursor.fetchall()}
    return punches, leaves, wfh, corrections, holidays


def evaluate_day(rules, records, employee_id, day):
    """(hours that count, hours still waiting for approval, issue text or None)."""
    punches, leaves, wfh, corrections, holidays = records
    full = rules["full_day"]
    punch = next((row for row in punches.get(employee_id, []) if row["work_date"] == day), None)
    punch_in = punch["punch_in"] if punch else None
    punch_out = punch["punch_out"] if punch else None
    credit = worked_between(rules, punch_in, punch_out)
    waiting = 0.0

    for row in corrections.get(employee_id, []):
        if row["work_date"] == day:
            corrected = worked_between(rules, row["requested_punch_in"] or punch_in,
                                       row["requested_punch_out"] or punch_out)
            if corrected > credit:
                waiting += corrected - credit if row["status"] == "Pending" else 0
                credit = corrected

    if day.weekday() < 5:
        if day in holidays:
            credit = max(credit, full)
        for row in leaves.get(employee_id, []):
            if row["start_date"] <= day <= row["end_date"] and day not in holidays:
                # A half day counts as half of the 9-hour day, which is 4.5 hours.
                share = rules["day_total_hours"] / 2 if row["duration_type"] == "Half Day" else full
                added = min(share, max(full - credit, 0))
                credit += added
                waiting += added if row["status"] == "Pending" else 0
        for row in wfh.get(employee_id, []):
            if row["start_date"] <= day <= row["end_date"] and not punch and credit < full:
                login = datetime.combine(day, datetime.min.time()) + row["login_time"]
                logout = datetime.combine(day, datetime.min.time()) + row["logout_time"]
                added = min(worked_between(rules, login, logout), full - credit)
                credit += added
                waiting += added if row["status"] == "Pending" else 0

    issue = None
    if day.weekday() < 5 and credit < full - 0.01:
        if punch_in and not punch_out:
            issue = "Missing punch out"
        elif punch_out and not punch_in:
            issue = "Missing punch in"
        elif not punch and credit == 0:
            issue = "No punches or leave"
        else:
            issue = f"Only {hours(credit)}"
    return credit, waiting, issue


def evaluate_week(rules, records, employee, monday):
    """None if the employee had not joined; otherwise hours, requirement and problem days."""
    joined = employee["joining_date"]
    days = [monday + timedelta(days=offset) for offset in range(7)]
    missed = sum(1 for day in days[:5] if joined and day < joined)
    required = max(rules["weekly_min_hours"] - rules["full_day"] * missed, 0) if missed < 5 else 0
    if not required:
        return None
    total = waiting = 0.0
    issues = []
    for day in days:
        if joined and day < joined:
            continue
        credit, pending, issue = evaluate_day(rules, records, employee["id"], day)
        total += credit
        waiting += pending
        if issue:
            issues.append({"date": day.isoformat(), "label": day_label(day), "text": issue})
    return {
        "weekStart": monday.isoformat(),
        "weekEnd": days[6].isoformat(),
        "worked": round(total, 1),
        "required": required,
        "waiting": round(waiting, 1),
        "short": total < required - 0.01,
        "issues": issues,
    }


def evaluate_month(cursor, employee_id=None):
    """[(employee, [weeks])] for the month and department picked in the request."""
    where = "e.employment_status IN ('Active', 'Probation')"
    params = []
    if employee_id:
        where, params = "e.id = %s", [employee_id]
    elif request.args.get("departmentId", type=int):
        where += " AND e.department_id = %s"
        params.append(request.args.get("departmentId", type=int))
    cursor.execute(
        f"""
        SELECT e.id, e.employee_code, e.full_name, e.joining_date, d.name AS department
        FROM employees e LEFT JOIN departments d ON d.id = e.department_id
        WHERE {where} ORDER BY e.employee_code
        """,
        params,
    )
    people = cursor.fetchall()
    mondays = completed_weeks(*chosen_month())
    if not mondays:
        return [(person, []) for person in people]
    rules = settings(cursor)
    records = load_records(cursor, mondays[0], mondays[-1] + timedelta(days=6))
    result = []
    for person in people:
        weeks = [evaluate_week(rules, records, person, monday) for monday in mondays]
        result.append((person, [week for week in weeks if week]))
    return result


def person_payload(person):
    return {"employeeId": person["id"], "employeeCode": person["employee_code"],
            "fullName": person["full_name"], "department": person["department"],
            "isSelf": person["id"] == g.session["employee_id"]}


def query_index(cursor):
    """{(employee_id, week_start): query} with when it was last reminded."""
    cursor.execute(
        """
        SELECT q.*,
          (SELECT m.sender_id FROM attendance_query_messages m WHERE m.query_id = q.id ORDER BY m.id DESC LIMIT 1)
            AS last_sender,
          (SELECT MAX(m.created_at) FROM attendance_query_messages m WHERE m.query_id = q.id AND m.kind = 'reminder')
            AS reminded_at
        FROM attendance_queries q
        """
    )
    return {(row["employee_id"], row["week_start"].isoformat()): row for row in cursor.fetchall()}


# HR: shortfall list and reminders

@attendance.get("/hr/attendance/shortfall")
@require_hr
def shortfall():
    rows = []
    with db_cursor() as cursor:
        queries = query_index(cursor)
        for person, weeks in evaluate_month(cursor):
            for week in weeks:
                query = queries.get((person["id"], week["weekStart"]))
                if not week["short"] or (query and query["status"] == "Resolved"):
                    continue
                reminded = query and query["reminded_at"]
                rows.append({
                    **person_payload(person), **week,
                    "queryId": query["id"] if query else None,
                    "awaitingHr": bool(query) and query["last_sender"] == person["id"],
                    "remindedToday": bool(reminded) and reminded.date() == date.today(),
                })
    return jsonify({"rows": rows})


def open_query(cursor, employee_id, monday):
    """The single query for this employee and week, created or reopened as needed."""
    cursor.execute(
        """
        INSERT INTO attendance_queries (employee_id, week_start) VALUES (%s, %s)
        ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id), status = 'Open', resolved_by = NULL, resolved_at = NULL
        """,
        (employee_id, monday),
    )
    return cursor.lastrowid


def add_message(cursor, query_id, body, kind="message"):
    cursor.execute(
        """
        INSERT INTO attendance_query_messages (query_id, sender_id, kind, body, created_at)
        VALUES (%s, %s, %s, %s, NOW())
        """,
        (query_id, g.session["employee_id"], kind, body[:1000]),
    )


def parse_day(value):
    try:
        return date.fromisoformat(str(value))
    except ValueError:
        return None


@attendance.post("/hr/attendance/remind")
@require_hr
def remind():
    items = (request.get_json(silent=True) or {}).get("items")
    if not isinstance(items, list) or not items:
        return jsonify({"error": "Select at least one employee."}), 400
    queued, skipped = 0, []
    with db_cursor(commit=True) as cursor:
        rules = settings(cursor)
        queries = query_index(cursor)
        for item in items:
            monday = parse_day(item.get("weekStart")) if isinstance(item, dict) else None
            cursor.execute("SELECT id, full_name, official_email, joining_date FROM employees WHERE id = %s",
                           (item.get("employeeId") if monday else None,))
            person = cursor.fetchone()
            if not person or monday.weekday() != 0 or monday + timedelta(days=4) >= date.today():
                skipped.append("An item was not a finished week.")
                continue
            name = person["full_name"]
            query = queries.get((person["id"], monday.isoformat()))
            # Check again now: the employee may have fixed it since the list was loaded.
            week = evaluate_week(rules, load_records(cursor, monday, monday + timedelta(days=6)), person, monday)
            if person["id"] == g.session["employee_id"]:
                skipped.append(f"{name}: you cannot send yourself a reminder.")
            elif not week or not week["short"] or (query and query["status"] == "Resolved"):
                skipped.append(f"{name}: no longer short for the week of {day_label(monday)}.")
            elif query and query["reminded_at"] and query["reminded_at"].date() == date.today():
                skipped.append(f"{name}: already reminded today.")
            else:
                problems = "; ".join(f"{issue['label']}: {issue['text']}" for issue in week["issues"])
                body = (f"Your hours for the week of {day_label(monday)} are {hours(week['worked'])} "
                        f"of {hours(week['required'])}. {problems}. Please update your punches or leave, or reply here.")
                add_message(cursor, open_query(cursor, person["id"], monday), body, "reminder")
                cursor.execute(
                    """
                    INSERT INTO email_outbox (employee_id, recipient, subject, body, created_at)
                    VALUES (%s, %s, %s, %s, NOW())
                    """,
                    (person["id"], person["official_email"], "Attendance shortfall", body),
                )
                queued += 1
    return jsonify({"queued": queued, "skipped": skipped})


# HR: the Attendance tab

@attendance.get("/hr/attendance/summary")
@require_hr
def summary():
    with db_cursor() as cursor:
        rows = [{**person_payload(person), "weeks": weeks} for person, weeks in evaluate_month(cursor)]
    mondays = completed_weeks(*chosen_month())
    return jsonify({"weekStarts": [monday.isoformat() for monday in mondays], "employees": rows})


@attendance.get("/hr/attendance/employees/<int:employee_id>")
@require_hr
def employee_month(employee_id):
    start, end = chosen_month()
    with db_cursor() as cursor:
        found = evaluate_month(cursor, employee_id)
        if not found:
            return jsonify({"error": "Employee not found."}), 404
        cursor.execute("SELECT type_key AS `key`, label FROM leave_types WHERE type_key <> 'floating' ORDER BY sort_order")
        leave_types = cursor.fetchall()
    person, weeks = found[0]
    punches, holidays, leaves, wfh_rows = load_month_context(employee_id, start, end)
    days = []
    current = start
    while current <= end:
        days.append(build_day_payload(current, date.today(), punches.get(current), holidays.get(current),
                                      find_leave_for_day(leaves, current), find_wfh_for_day(wfh_rows, current)))
        current += timedelta(days=1)
    today = date.today()
    balance_year = today.year if start.year > today.year else start.year
    balances = leave_balances(employee_id, balance_year)
    return jsonify({
        "employee": person_payload(person),
        "today": today.isoformat(),
        "days": days,
        "weeks": weeks,
        "leaveTypes": leave_types,
        "balances": {key: balances[key]["balance"] for key in ("casual", "earned")},
        "futureYearLeave": start.year > today.year,
    })


def edit_target(cursor, employee_id, payload):
    """(day, reason, error response) common to HR's punch and leave edits."""
    day = parse_day(payload.get("date"))
    reason = str(payload.get("reason") or "").strip()[:500]
    cursor.execute("SELECT joining_date FROM employees WHERE id = %s", (employee_id,))
    person = cursor.fetchone()
    message = None
    if not person:
        message = "Employee not found."
    elif employee_id == g.session["employee_id"]:
        message = "You cannot edit your own attendance. Ask another HR user."
    elif not day:
        message = "Choose a date."
    elif person["joining_date"] and day < person["joining_date"]:
        message = "The employee had not joined on that date."
    elif not reason:
        message = "Enter a reason."
    return day, reason, (jsonify({"error": message}), 400) if message else None


def record_edit(cursor, employee_id, day, description, reason):
    cursor.execute(
        """
        INSERT INTO hr_attendance_edits (employee_id, work_date, description, reason, edited_by, created_at)
        VALUES (%s, %s, %s, %s, %s, NOW())
        """,
        (employee_id, day, description, reason, g.session["employee_id"]),
    )
    monday = day - timedelta(days=day.weekday())
    cursor.execute("SELECT id FROM attendance_queries WHERE employee_id = %s AND week_start = %s AND status = 'Open'",
                   (employee_id, monday))
    query = cursor.fetchone()
    if query:
        add_message(cursor, query["id"], f"{day_label(day)}: {description}. Reason: {reason}", "action")


@attendance.post("/hr/attendance/employees/<int:employee_id>/punches")
@require_hr
def hr_punches(employee_id):
    payload = request.get_json(silent=True) or {}
    with db_cursor(commit=True) as cursor:
        day, reason, error = edit_target(cursor, employee_id, payload)
        if error:
            return error
        if day > date.today():
            return jsonify({"error": "Punches cannot be added for a future date."}), 400
        if approved_full_day_leave(employee_id, day):
            return jsonify({"error": "This day is an approved full-day leave, so punches cannot be saved."}), 400
        try:
            start, end = (
                datetime.combine(day, datetime.strptime(payload[key][:5], "%H:%M").time()) if payload.get(key) else None
                for key in ("punchIn", "punchOut")
            )
        except (TypeError, ValueError):
            return jsonify({"error": "Enter valid punch times."}), 400
        if not start and not end:
            return jsonify({"error": "Enter punch in, punch out, or both."}), 400
        if start and end and end < start:
            return jsonify({"error": "Punch out must be after punch in."}), 400
        cursor.execute(
            """
            INSERT INTO attendance_days (employee_id, work_date, punch_in, punch_out) VALUES (%s, %s, %s, %s)
            ON DUPLICATE KEY UPDATE punch_in = VALUES(punch_in), punch_out = VALUES(punch_out)
            """,
            (employee_id, day, start, end),
        )
        times = f"in {start:%H:%M}" if start else "in —"
        times += f", out {end:%H:%M}" if end else ", out —"
        record_edit(cursor, employee_id, day, f"HR set punches ({times})", reason)
    return jsonify({"ok": True})


@attendance.post("/hr/attendance/employees/<int:employee_id>/leave")
@require_hr
def hr_leave(employee_id):
    payload = request.get_json(silent=True) or {}
    key = payload.get("leaveTypeKey")
    half = payload.get("duration") == "Half Day"
    session = payload.get("session") if half else None
    with db_cursor(commit=True) as cursor:
        day, reason, error = edit_target(cursor, employee_id, payload)
        if error:
            return error
        cursor.execute("SELECT label FROM leave_types WHERE type_key = %s AND type_key <> 'floating'", (key,))
        leave_type = cursor.fetchone()
        if not leave_type:
            return jsonify({"error": "Choose a leave type."}), 400
        if half and session not in ("Morning", "Afternoon"):
            return jsonify({"error": "Choose Morning or Afternoon."}), 400
        cursor.execute("SELECT 1 FROM holidays WHERE holiday_date = %s", (day,))
        if day.weekday() >= 5 or cursor.fetchone():
            return jsonify({"error": "Leave cannot be added on a weekend or holiday."}), 400
        cursor.execute("SELECT id FROM employees WHERE id = %s FOR UPDATE", (employee_id,))
        cursor.execute(
            """
            SELECT 1 FROM leaves_data WHERE employee_id = %s AND status IN ('Pending', 'Approved')
              AND start_date <= %s AND end_date >= %s
            """,
            (employee_id, day, day),
        )
        if cursor.fetchone():
            return jsonify({"error": "A leave request already covers this date."}), 409
        count = 0.5 if half else 1
        problem = future_year_leave_error(key, day)
        if problem:
            return jsonify({"error": problem}), 400
        balance_year = balance_year_for_leave(day)
        if key in ("casual", "earned") and count > leave_balances(employee_id, balance_year)[key]["balance"]:
            if day.year > date.today().year:
                return jsonify({
                    "error": "Not enough Earned Leave balance. Leave in a later year uses this year's earned leave balance."
                }), 400
            return jsonify({"error": f"Not enough {leave_type['label']} balance."}), 400
        cursor.execute(
            """
            INSERT INTO leaves_data (employee_id, leave_type_key, leave_type_label, start_date, end_date,
              duration_type, day_count, half_day_session, description, status, reviewed_at)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, 'Approved', NOW())
            """,
            (employee_id, key, leave_type["label"], day, day, "Half Day" if half else "Full Day", count, session,
             f"Added by HR: {reason}"[:500]),
        )
        record_edit(cursor, employee_id, day,
                    f"HR added {leave_type['label']}{f' (half day, {session})' if half else ''}", reason)
    return jsonify({"ok": True})


# Queries: HR and the employee write back and forth until HR resolves

def query_payload(cursor, query):
    cursor.execute(
        """
        SELECT m.kind, m.body, m.created_at, m.sender_id, e.full_name
        FROM attendance_query_messages m JOIN employees e ON e.id = m.sender_id
        WHERE m.query_id = %s ORDER BY m.id
        """,
        (query["id"],),
    )
    messages = cursor.fetchall()
    return {
        "id": query["id"],
        "employeeId": query["employee_id"],
        "employeeName": query["full_name"],
        "weekStart": query["week_start"].isoformat(),
        "status": query["status"],
        "awaitingHr": bool(messages) and messages[-1]["sender_id"] == query["employee_id"],
        "messages": [
            {"kind": row["kind"], "body": row["body"], "sender": row["full_name"],
             "fromEmployee": row["sender_id"] == query["employee_id"], "createdAt": row["created_at"].isoformat()}
            for row in messages
        ],
    }


def select_queries(cursor, where="1 = 1", params=()):
    cursor.execute(
        f"""
        SELECT q.*, e.full_name FROM attendance_queries q JOIN employees e ON e.id = q.employee_id
        WHERE {where} ORDER BY q.status, q.week_start DESC, q.id DESC
        """,
        params,
    )
    return [query_payload(cursor, row) for row in cursor.fetchall()]


@attendance.get("/hr/attendance/queries")
@require_hr
def all_queries():
    department = request.args.get("departmentId", type=int)
    with db_cursor() as cursor:
        rows = select_queries(cursor, "e.department_id = %s", (department,)) if department else select_queries(cursor)
    return jsonify({"queries": rows})


@attendance.post("/hr/attendance/queries")
@require_hr
def start_query():
    payload = request.get_json(silent=True) or {}
    monday = parse_day(payload.get("weekStart"))
    body = str(payload.get("body") or "").strip()
    employee_id = payload.get("employeeId")
    if not monday or monday.weekday() != 0 or not body or not isinstance(employee_id, int):
        return jsonify({"error": "Write a message."}), 400
    if employee_id == g.session["employee_id"]:
        return jsonify({"error": "You cannot raise a query with yourself."}), 400
    with db_cursor(commit=True) as cursor:
        cursor.execute("SELECT 1 FROM employees WHERE id = %s", (employee_id,))
        if not cursor.fetchone():
            return jsonify({"error": "Employee not found."}), 404
        query_id = open_query(cursor, employee_id, monday)
        add_message(cursor, query_id, body)
        result = select_queries(cursor, "q.id = %s", (query_id,))[0]
    return jsonify(result), 201


@attendance.get("/attendance-queries")
@require_auth
def my_queries():
    with db_cursor() as cursor:
        rows = select_queries(cursor, "q.employee_id = %s", (g.session["employee_id"],))
    return jsonify({"queries": rows})


@attendance.post("/attendance-queries/<int:query_id>/messages")
@require_auth
def reply(query_id):
    """The employee it belongs to, or HR. Nobody else can see that it exists."""
    body = str((request.get_json(silent=True) or {}).get("body") or "").strip()
    if not body:
        return jsonify({"error": "Write a message."}), 400
    with db_cursor(commit=True) as cursor:
        cursor.execute("SELECT * FROM attendance_queries WHERE id = %s FOR UPDATE", (query_id,))
        query = cursor.fetchone()
        if not query or (g.session["role"] != "hr" and query["employee_id"] != g.session["employee_id"]):
            return jsonify({"error": "Query not found."}), 404
        if query["status"] == "Resolved":
            return jsonify({"error": "This query is resolved."}), 409
        add_message(cursor, query_id, body)
        result = select_queries(cursor, "q.id = %s", (query_id,))[0]
    return jsonify(result)


@attendance.post("/hr/attendance/queries/<int:query_id>/resolve")
@require_hr
def resolve(query_id):
    with db_cursor(commit=True) as cursor:
        cursor.execute(
            """
            UPDATE attendance_queries SET status = 'Resolved', resolved_by = %s, resolved_at = NOW()
            WHERE id = %s AND status = 'Open' AND employee_id <> %s
            """,
            (g.session["employee_id"], query_id, g.session["employee_id"]),
        )
        if not cursor.rowcount:
            return jsonify({"error": "This query cannot be resolved."}), 409
        result = select_queries(cursor, "q.id = %s", (query_id,))[0]
    return jsonify(result)


def attendance_notifications(cursor, employee_id):
    """(type, id, title, body, reference, when) for the employee's notification list."""
    notes = []
    for query in select_queries(cursor, "q.employee_id = %s", (employee_id,)):
        from_hr = [message for message in query["messages"] if not message["fromEmployee"]]
        if not from_hr:
            continue
        resolved = query["status"] == "Resolved"
        latest = from_hr[-1]
        notes.append((
            "attendancequery", query["id"],
            "Attendance query resolved" if resolved else "Attendance query from HR",
            latest["body"], f"AQ-{query['id']:04d}", datetime.fromisoformat(latest["createdAt"]),
        ))
    cursor.execute("SELECT * FROM hr_attendance_edits WHERE employee_id = %s", (employee_id,))
    for row in cursor.fetchall():
        notes.append((
            "attendanceedit", row["id"], "Attendance updated by HR",
            f"{day_label(row['work_date'])}: {row['description']}. Reason: {row['reason']}",
            f"AE-{row['id']:04d}", row["created_at"],
        ))
    return notes
