"""Who decides a request, and the checks made before a decision is saved."""
from datetime import date

from flask import Blueprint, g, jsonify, request

from attendance_rules import balance_year_for_leave, future_year_leave_error, leave_balances
from auth import require_auth, require_hr
from db import db_cursor

approvals = Blueprint("approvals", __name__, url_prefix="/api")

# Leave and work from home go to the employee's manager. Attendance corrections go to HR.
KINDS = {
    "leave": "leaves_data",
    "wfh": "wfh_requests",
    "correction": "attendance_corrections",
}


def is_ceo(cursor, employee_id):
    cursor.execute("SELECT role FROM employees WHERE id = %s", (employee_id,))
    row = cursor.fetchone()
    return bool(row and row["role"] == "ceo")


def leave_warning(cursor, row):
    """Why this leave should not be approved, or None. Pending days are already held in the balance."""
    cursor.execute(
        """
        SELECT id FROM leaves_data
        WHERE employee_id = %s AND id <> %s AND status = 'Approved'
          AND start_date <= %s AND end_date >= %s
        """,
        (row["employee_id"], row["id"], row["end_date"], row["start_date"]),
    )
    if cursor.fetchone():
        return "An approved leave already covers these dates."
    problem = future_year_leave_error(row["leave_type_key"], row["start_date"])
    if problem:
        return problem
    if row["leave_type_key"] in ("casual", "earned"):
        year = balance_year_for_leave(row["start_date"], date.today())
        balance = leave_balances(row["employee_id"], year)[row["leave_type_key"]]["balance"]
        if balance < 0:
            return "The leave balance is no longer enough."
    return None


def wfh_warning(cursor, row):
    cursor.execute(
        """
        SELECT id FROM wfh_requests
        WHERE employee_id = %s AND id <> %s AND status = 'Approved'
          AND start_date <= %s AND end_date >= %s
        """,
        (row["employee_id"], row["id"], row["end_date"], row["start_date"]),
    )
    return "An approved work from home request already covers these dates." if cursor.fetchone() else None


def apply_correction(cursor, row):
    """Write the requested punches. A blank requested time keeps the punch already recorded."""
    cursor.execute(
        "SELECT punch_in, punch_out FROM attendance_days WHERE employee_id = %s AND work_date = %s",
        (row["employee_id"], row["work_date"]),
    )
    current = cursor.fetchone() or {}
    punch_in = row["requested_punch_in"] or current.get("punch_in")
    punch_out = row["requested_punch_out"] or current.get("punch_out")
    cursor.execute(
        """
        INSERT INTO attendance_days (employee_id, work_date, punch_in, punch_out)
        VALUES (%s, %s, %s, %s)
        ON DUPLICATE KEY UPDATE punch_in = VALUES(punch_in), punch_out = VALUES(punch_out)
        """,
        (row["employee_id"], row["work_date"], punch_in, punch_out),
    )


def decide(cursor, kind, request_id, decision, comment, actor_id, allowed):
    """Save one decision. Returns None, or why it was skipped."""
    table = KINDS[kind]
    cursor.execute(f"SELECT * FROM {table} WHERE id = %s FOR UPDATE", (request_id,))
    row = cursor.fetchone()
    if not row:
        return "Request not found."
    if row["status"] != "Pending":
        return f"Already {row['status'].lower()}."
    if row["employee_id"] == actor_id:
        return "You cannot decide your own request."
    if not allowed(cursor, row["employee_id"]):
        return "This request is not yours to decide."
    if decision == "Approved":
        warning = leave_warning(cursor, row) if kind == "leave" else wfh_warning(cursor, row) if kind == "wfh" else None
        if warning:
            return warning
        if kind == "correction":
            apply_correction(cursor, row)
    cursor.execute(
        f"""
        UPDATE {table}
        SET status = %s, review_comment = %s, reviewed_by = %s, reviewed_at = NOW()
        WHERE id = %s
        """,
        (decision, comment or None, actor_id, request_id),
    )
    return None


def read_decision():
    payload = request.get_json(silent=True) or {}
    items = payload.get("items")
    decision = payload.get("decision")
    comment = str(payload.get("comment") or "").strip()[:500]
    if not isinstance(items, list) or not items or not all(
        isinstance(item, dict) and item.get("kind") in KINDS and isinstance(item.get("id"), int) for item in items
    ):
        return None, (jsonify({"error": "Select at least one request."}), 400)
    if decision not in ("Approved", "Rejected"):
        return None, (jsonify({"error": "Choose approve or reject."}), 400)
    if decision == "Rejected" and not comment:
        return None, (jsonify({"error": "Enter a reason for rejection."}), 400)
    return (items, decision, comment), None


def decide_many(items, decision, comment, allowed_kinds, allowed):
    actor = g.session["employee_id"]
    decided, skipped = [], []
    with db_cursor(commit=True) as cursor:
        for item in items:
            if item["kind"] not in allowed_kinds:
                reason = "This request is decided by someone else."
            else:
                reason = decide(cursor, item["kind"], item["id"], decision, comment, actor, allowed)
            if reason:
                skipped.append({"kind": item["kind"], "id": item["id"], "reason": reason})
            else:
                decided.append({"kind": item["kind"], "id": item["id"]})
    return jsonify({"decided": decided, "skipped": skipped})


def clock(value):
    if value is None:
        return None
    if hasattr(value, "hour"):
        return value.strftime("%H:%M")
    minutes = int(value.total_seconds()) // 60
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


def request_item(kind, row):
    item = {
        "kind": kind,
        "id": row["id"],
        "employeeId": row["employee_id"],
        "employeeName": row["full_name"],
        "employeeCode": row["employee_code"],
        "status": row["status"],
        "comment": row.get("review_comment"),
        "createdAt": row["created_at"].isoformat(),
        "warning": None,
        "details": [],
    }
    if kind == "leave":
        item.update(
            reference=f"LR-{row['id']}",
            type=row["leave_type_label"],
            dates=f"{row['start_date'].isoformat()} to {row['end_date'].isoformat()}",
            days=float(row["day_count"]),
            description=row["description"],
        )
        item["details"] = [
            ("Leave type", row["leave_type_label"]),
            ("Dates", item["dates"]),
            ("Duration", row["duration_type"]),
            ("Session", row["half_day_session"]),
            ("Days", row["day_count"]),
            ("Reason", row["description"]),
        ]
    elif kind == "wfh":
        item.update(
            reference=f"WFH-{row['id']}",
            type="Work From Home",
            dates=f"{row['start_date'].isoformat()} to {row['end_date'].isoformat()}",
            days=None,
            description=row["description"],
        )
        item["details"] = [
            ("Dates", item["dates"]),
            ("Login", clock(row["login_time"])),
            ("Logout", clock(row["logout_time"])),
            ("Break (minutes)", row["break_minutes"]),
            ("Reason", row["description"]),
        ]
    else:
        item.update(
            reference=f"AC-{row['id']}",
            type="Attendance Correction",
            dates=row["work_date"].isoformat(),
            days=None,
            description=row["reason"],
        )
        item["details"] = [
            ("Work date", item["dates"]),
            ("Recorded punch in", clock(row["original_punch_in"])),
            ("Recorded punch out", clock(row["original_punch_out"])),
            ("Requested punch in", clock(row["requested_punch_in"])),
            ("Requested punch out", clock(row["requested_punch_out"])),
            ("Reason", row["reason"]),
        ]
    item["details"] = [{"label": label, "value": str(value)} for label, value in item["details"] if value not in (None, "")]
    return item


def load_queue(cursor, kinds, employee_filter, params, status, search):
    items = []
    for kind in kinds:
        table = KINDS[kind]
        where = [employee_filter]
        values = list(params)
        if status in ("Pending", "Approved", "Rejected"):
            where.append(f"r.status = %s")
            values.append(status)
        if search:
            where.append("(e.full_name LIKE %s OR e.employee_code LIKE %s)")
            values.extend([f"%{search}%", f"%{search}%"])
        cursor.execute(
            f"""
            SELECT r.*, e.full_name, e.employee_code
            FROM {table} r JOIN employees e ON e.id = r.employee_id
            WHERE {' AND '.join(where)}
            ORDER BY r.created_at DESC
            """,
            values,
        )
        for row in cursor.fetchall():
            item = request_item(kind, row)
            if row["status"] == "Pending":
                if kind == "leave":
                    item["warning"] = leave_warning(cursor, row)
                elif kind == "wfh":
                    item["warning"] = wfh_warning(cursor, row)
            items.append(item)
    items.sort(key=lambda item: item["createdAt"], reverse=True)
    return items


def require_approver(handler):
    """Managers and the CEO. Flask checks this; hiding the screen is not enough."""
    from functools import wraps

    @wraps(handler)
    @require_auth
    def wrapper(*args, **kwargs):
        cursor_role = g.session["role"]
        with db_cursor() as cursor:
            cursor.execute(
                "SELECT 1 FROM employees WHERE manager_id = %s OR manager_id_2 = %s LIMIT 1",
                (g.session["employee_id"], g.session["employee_id"]),
            )
            has_reports = cursor.fetchone() is not None
        if cursor_role not in ("manager", "ceo") and not has_reports:
            return jsonify({"error": "Only a reporting manager can approve these requests."}), 403
        return handler(*args, **kwargs)

    return wrapper


@approvals.get("/manager/requests")
@require_approver
def manager_queue():
    status = request.args.get("status", "Pending")
    search = (request.args.get("search") or "").strip()
    kind = request.args.get("kind")
    kinds = [kind] if kind in ("leave", "wfh") else ["leave", "wfh"]
    with db_cursor() as cursor:
        items = load_queue(
            cursor,
            kinds,
            "(e.manager_id = %s OR e.manager_id_2 = %s)",
            [g.session["employee_id"], g.session["employee_id"]],
            status,
            search,
        )
        cursor.execute(
            """
            SELECT
              (SELECT COUNT(*) FROM leaves_data r JOIN employees e ON e.id = r.employee_id
               WHERE (e.manager_id = %s OR e.manager_id_2 = %s) AND r.status = 'Pending')
              +
              (SELECT COUNT(*) FROM wfh_requests r JOIN employees e ON e.id = r.employee_id
               WHERE (e.manager_id = %s OR e.manager_id_2 = %s) AND r.status = 'Pending') AS pending
            """,
            (g.session["employee_id"], g.session["employee_id"], g.session["employee_id"], g.session["employee_id"]),
        )
        pending = cursor.fetchone()["pending"]
    return jsonify({"requests": items, "pending": pending})


@approvals.post("/manager/requests/decide")
@require_approver
def manager_decide():
    parsed, error = read_decision()
    if error:
        return error
    items, decision, comment = parsed
    actor = g.session["employee_id"]

    def reports_to_me(cursor, employee_id):
        cursor.execute("SELECT manager_id, manager_id_2 FROM employees WHERE id = %s", (employee_id,))
        row = cursor.fetchone()
        return bool(row and actor in (row["manager_id"], row["manager_id_2"]))

    return decide_many(items, decision, comment, ("leave", "wfh"), reports_to_me)


@approvals.get("/hr/corrections")
@require_hr
def hr_correction_queue():
    status = request.args.get("status", "Pending")
    search = (request.args.get("search") or "").strip()
    department = request.args.get("departmentId", type=int)
    where, params = "1 = 1", []
    if department:
        where, params = "e.department_id = %s", [department]
    with db_cursor() as cursor:
        items = load_queue(cursor, ["correction"], where, params, status, search)
        cursor.execute(
            """
            SELECT COUNT(*) AS pending
            FROM attendance_corrections r JOIN employees e ON e.id = r.employee_id
            WHERE r.status = 'Pending' AND r.employee_id <> %s
            """
            + (" AND e.department_id = %s" if department else ""),
            [g.session["employee_id"], *params],
        )
        pending = cursor.fetchone()["pending"]
    for item in items:
        item["canDecide"] = item["status"] == "Pending" and item["employeeId"] != g.session["employee_id"]
    return jsonify({"requests": items, "pending": pending})


@approvals.post("/hr/corrections/decide")
@require_hr
def save_correction_decisions():
    parsed, error = read_decision()
    if error:
        return error
    items, decision, comment = parsed
    return decide_many(items, decision, comment, ("correction",), lambda cursor, employee_id: True)
