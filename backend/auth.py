"""Session checks shared by the employee and HR routes."""
from datetime import datetime, timezone
from functools import wraps

from flask import g, jsonify, request

from db import db_cursor

# Anyone else (Inactive, Exited) cannot sign in.
ACTIVE_STATUSES = ("Active", "Probation")


def utcnow():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def get_bearer_token():
    header = request.headers.get("Authorization", "")
    if header.startswith("Bearer "):
        return header[7:].strip()
    return None


def apply_due_changes():
    # Login and session checks live outside the HR employee routes, so due status changes
    # must be applied here as well. Otherwise an Inactive date can arrive and sign-in still works.
    from employees import apply_due_employee_changes

    apply_due_employee_changes()


def load_session():
    token = get_bearer_token()
    if not token:
        return None
    apply_due_changes()
    with db_cursor() as cursor:
        cursor.execute(
            """
            SELECT s.id, s.employee_id, s.expires_at, s.revoked_at, e.role, e.employment_status,
                   d.name AS department_name
            FROM sessions s
            JOIN employees e ON e.id = s.employee_id
            LEFT JOIN departments d ON d.id = e.department_id
            WHERE s.id = %s
            """,
            (token,),
        )
        session = cursor.fetchone()
    if not session or session["revoked_at"] or session["expires_at"] < utcnow():
        return None
    if session["employment_status"] not in ACTIVE_STATUSES:
        return None
    return session


def require_auth(handler):
    """Any signed-in person. Otherwise 401."""

    @wraps(handler)
    def wrapper(*args, **kwargs):
        session = load_session()
        if not session:
            return jsonify({"error": "Session expired or sign-in required."}), 401
        g.session = session
        return handler(*args, **kwargs)

    return wrapper


def hr_access(role, department, status):
    """HR portal: the HR role, or an Active employee in the HR department. Probation does not count."""
    return status == "Active" and (role == "hr" or department == "HR")


def require_hr(handler):
    """Signed in and allowed to use the HR portal. Everyone else gets 403."""

    @wraps(handler)
    @require_auth
    def wrapper(*args, **kwargs):
        session = g.session
        if not hr_access(session["role"], session["department_name"], session["employment_status"]):
            return jsonify({"error": "HR access only."}), 403
        return handler(*args, **kwargs)

    return wrapper
