"""Calendar and leave-balance rules shared by the employee and HR routes."""
from calendar import monthrange
from datetime import date, datetime, time, timedelta

from db import db_cursor

CASUAL_LEAVE_PER_MONTH = 1
EARNED_LEAVE_PER_MONTH = 1.5
EARNED_CARRY_FACTOR = 1.25 / 1.5
EARNED_CARRY_CAP = 30
SHIFT_START = "09:00"
SHIFT_END = "18:00"


def months_accrued(joining_date, today, year=None):
    year = year or today.year
    year_start = date(year, 1, 1)
    year_end = date(year, 12, 31)
    as_of = min(today, year_end)
    if as_of < year_start:
        return 0
    if not joining_date or joining_date > as_of:
        return 0
    start = joining_date if joining_date > year_start else year_start
    return (as_of.year - start.year) * 12 + (as_of.month - start.month) + 1


def used_leave(employee_id, year):
    used = {"casual": 0.0, "earned": 0.0}
    year_start = date(year, 1, 1)
    year_end = date(year, 12, 31)
    with db_cursor() as cursor:
        cursor.execute(
            """
            SELECT leave_type_key, COALESCE(SUM(day_count), 0) AS used_days
            FROM leaves_data
            WHERE employee_id = %s
              AND leave_type_key IN ('casual', 'earned')
              AND status IN ('Pending', 'Approved')
              AND (
                (leave_type_key = 'casual' AND start_date BETWEEN %s AND %s)
                OR (
                  leave_type_key = 'earned'
                  AND (
                    (start_date BETWEEN %s AND %s AND YEAR(created_at) >= %s)
                    OR (YEAR(created_at) = %s AND YEAR(start_date) > %s)
                  )
                )
              )
            GROUP BY leave_type_key
            """,
            (employee_id, year_start, year_end, year_start, year_end, year, year, year),
        )
        for row in cursor.fetchall():
            used[row["leave_type_key"]] = float(row["used_days"])
    return used


def balance_year_for_leave(start, today=None):
    """Future-year leave is charged to the current year's balance."""
    today = today or date.today()
    return today.year if start.year > today.year else start.year


def future_year_leave_error(leave_type_key, start, today=None):
    """Later-year leave can be earned leave or leave without pay."""
    today = today or date.today()
    if start.year > today.year and leave_type_key not in ("earned", "lwp"):
        return (
            f"Leave in {start.year} can only be earned leave or leave without pay. "
            "Earned leave uses this year's earned leave balance."
        )
    return None


def carried_earned(remaining):
    """Year-end earned leave carried into the next year. Casual leave is never carried."""
    if remaining <= 0:
        return 0.0
    if remaining >= EARNED_CARRY_CAP:
        return float(EARNED_CARRY_CAP)
    return round(remaining * EARNED_CARRY_FACTOR, 2)


def earned_carried_in(employee_id, joining_date, year, today):
    """Earned leave brought in from completed earlier years."""
    if not joining_date or joining_date.year >= year:
        return 0.0
    opening = 0.0
    for earlier in range(joining_date.year, year):
        year_end = date(earlier, 12, 31)
        if year_end >= today:
            break
        months = months_accrued(joining_date, year_end, earlier)
        remaining = opening + months * EARNED_LEAVE_PER_MONTH - used_leave(employee_id, earlier)["earned"]
        opening = carried_earned(remaining)
    return opening


def leave_balances(employee_id, year=None):
    today = date.today()
    year = year or today.year
    with db_cursor() as cursor:
        cursor.execute("SELECT joining_date FROM employees WHERE id = %s", (employee_id,))
        employee = cursor.fetchone()
    joining = employee["joining_date"] if employee else None
    months = months_accrued(joining, today, year)
    carried = earned_carried_in(employee_id, joining, year, today)
    accrued = {
        "casual": months * CASUAL_LEAVE_PER_MONTH,
        "earned": carried + months * EARNED_LEAVE_PER_MONTH,
    }
    used = used_leave(employee_id, year)
    return {
        "casual": {
            "label": "Casual Leave",
            "accrued": accrued["casual"],
            "used": used["casual"],
            "balance": accrued["casual"] - used["casual"],
            "monthlyIncrease": CASUAL_LEAVE_PER_MONTH,
            "carriedForward": 0,
        },
        "earned": {
            "label": "Earned Leave",
            "accrued": accrued["earned"],
            "used": used["earned"],
            "balance": accrued["earned"] - used["earned"],
            "monthlyIncrease": EARNED_LEAVE_PER_MONTH,
            "carriedForward": carried,
        },
        "year": year,
    }


def format_clock(value):
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.strftime("%H:%M")
    if isinstance(value, time):
        return value.strftime("%H:%M")
    if isinstance(value, timedelta):
        total = int(value.total_seconds())
        hours, remainder = divmod(total, 3600)
        minutes = remainder // 60
        return f"{hours:02d}:{minutes:02d}"
    text = str(value)
    return text[:5] if len(text) >= 5 else text


def month_bounds(year, month):
    start = date(year, month, 1)
    end = date(year, month, monthrange(year, month)[1])
    return start, end


def leave_covers(leave, day):
    return leave["start_date"] <= day <= leave["end_date"]


def wfh_covers(row, day):
    return row["start_date"] <= day <= row["end_date"]


def punch_edit_start(today):
    this_monday = today - timedelta(days=today.weekday())
    return this_monday - timedelta(days=7)


def can_edit_punches(day, today):
    return punch_edit_start(today) <= day <= today


def build_day_payload(day, today, punch, holiday, leave, wfh):
    punch_in = format_clock(punch["punch_in"]) if punch else None
    punch_out = format_clock(punch["punch_out"]) if punch else None
    holiday_name = holiday["name"] if holiday else None
    leave_name = leave["leave_type_label"] if leave else None
    leave_status = leave["status"] if leave else None
    wfh_status = wfh["status"] if wfh else None

    if holiday:
        status = "Holiday"
    elif leave and leave["status"] == "Approved" and leave.get("duration_type") != "Half Day":
        status = "Leave"
    elif wfh and wfh["status"] == "Approved":
        status = "WFH"
    elif day.weekday() >= 5:
        status = "Weekly off"
    elif punch_in and punch_out:
        status = "Present"
    elif punch_in or punch_out:
        status = "Missing punch"
    elif day < today:
        status = "Absent"
    else:
        status = "Scheduled"

    hide_punches = status == "Leave"
    return {
        "date": day.isoformat(),
        "day": day.day,
        "weekday": day.weekday(),
        "status": status,
        "punchIn": None if hide_punches else punch_in,
        "punchOut": None if hide_punches else punch_out,
        "holidayName": holiday_name,
        "leaveName": leave_name,
        "leaveStatus": leave_status,
        "wfhStatus": wfh_status,
        "shiftStart": SHIFT_START,
        "shiftEnd": SHIFT_END,
        "hidePunches": hide_punches,
        "canEditPunches": can_edit_punches(day, today) and not hide_punches,
        "canPunchIn": day == today and not punch_in and status not in ("Holiday", "Leave", "Weekly off"),
        "canPunchOut": day == today and bool(punch_in) and not punch_out and not hide_punches,
    }


def approved_full_day_leave(employee_id, day):
    with db_cursor() as cursor:
        cursor.execute(
            """
            SELECT 1 FROM leaves_data
            WHERE employee_id = %s AND status = 'Approved' AND duration_type <> 'Half Day'
              AND start_date <= %s AND end_date >= %s
            """,
            (employee_id, day, day),
        )
        return cursor.fetchone() is not None


def load_month_context(employee_id, start, end):
    with db_cursor() as cursor:
        cursor.execute(
            """
            SELECT work_date, punch_in, punch_out
            FROM attendance_days
            WHERE employee_id = %s
              AND work_date BETWEEN %s AND %s
            """,
            (employee_id, start, end),
        )
        punches = {row["work_date"]: row for row in cursor.fetchall()}
        cursor.execute(
            """
            SELECT holiday_date, name
            FROM holidays
            WHERE holiday_date BETWEEN %s AND %s
            """,
            (start, end),
        )
        holidays = {row["holiday_date"]: row for row in cursor.fetchall()}
        cursor.execute(
            """
            SELECT start_date, end_date, leave_type_label, status, duration_type
            FROM leaves_data
            WHERE employee_id = %s
              AND status IN ('Pending', 'Approved')
              AND start_date <= %s
              AND end_date >= %s
            """,
            (employee_id, end, start),
        )
        leaves = cursor.fetchall()
        cursor.execute(
            """
            SELECT start_date, end_date, status
            FROM wfh_requests
            WHERE employee_id = %s
              AND status IN ('Pending', 'Approved')
              AND start_date <= %s
              AND end_date >= %s
            """,
            (employee_id, end, start),
        )
        wfh_rows = cursor.fetchall()
    return punches, holidays, leaves, wfh_rows


def find_leave_for_day(leaves, day):
    approved = next((row for row in leaves if row["status"] == "Approved" and leave_covers(row, day)), None)
    if approved:
        return approved
    return next((row for row in leaves if leave_covers(row, day)), None)


def find_wfh_for_day(rows, day):
    approved = next((row for row in rows if row["status"] == "Approved" and wfh_covers(row, day)), None)
    if approved:
        return approved
    return next((row for row in rows if wfh_covers(row, day)), None)
