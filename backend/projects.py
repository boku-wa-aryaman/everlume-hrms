"""Company projects for employees and HR."""
from datetime import date

from flask import Blueprint, g, jsonify, request

from auth import require_auth, require_hr
from db import db_cursor
from setup_projects import ensure_projects

projects = Blueprint("projects", __name__, url_prefix="/api")

VIEWS = ("all", "ongoing", "past")


def iso(value):
    return value.isoformat() if value else None


def project_status(end_date, today=None):
    today = today or date.today()
    if end_date and end_date < today:
        return "past"
    return "ongoing"


def load_projects(cursor, view="all", employee_id=None, mine_only=False, department_id=None):
    ensure_projects()
    today = date.today()
    where = ["1 = 1"]
    params = []
    if view == "ongoing":
        where.append("(p.end_date IS NULL OR p.end_date >= %s)")
        params.append(today)
    elif view == "past":
        where.append("(p.end_date IS NOT NULL AND p.end_date < %s)")
        params.append(today)
    if mine_only and employee_id:
        where.append(
            """
            (
              EXISTS (SELECT 1 FROM project_members m WHERE m.project_id = p.id AND m.employee_id = %s)
              OR p.project_manager_id = %s
            )
            """
        )
        params.extend([employee_id, employee_id])
    if department_id:
        where.append(
            "EXISTS (SELECT 1 FROM project_departments pd WHERE pd.project_id = p.id AND pd.department_id = %s)"
        )
        params.append(department_id)
    cursor.execute(
        f"""
        SELECT p.id, p.name, p.description, p.start_date, p.end_date, p.project_manager_id,
               mgr.full_name AS project_manager_name, mgr.employee_code AS project_manager_code
        FROM projects p
        LEFT JOIN employees mgr ON mgr.id = p.project_manager_id
        WHERE {' AND '.join(where)}
        ORDER BY p.start_date DESC, p.id DESC
        """,
        params,
    )
    rows = cursor.fetchall()
    if not rows:
        return []
    ids = [row["id"] for row in rows]
    marks = ", ".join(["%s"] * len(ids))
    cursor.execute(
        f"""
        SELECT pd.project_id, d.id, d.name
        FROM project_departments pd
        JOIN departments d ON d.id = pd.department_id
        WHERE pd.project_id IN ({marks})
        ORDER BY d.name
        """,
        ids,
    )
    departments = {}
    for row in cursor.fetchall():
        departments.setdefault(row["project_id"], []).append({"id": row["id"], "name": row["name"]})
    cursor.execute(
        f"""
        SELECT pm.project_id, e.id, e.full_name, e.employee_code, d.name AS department
        FROM project_members pm
        JOIN employees e ON e.id = pm.employee_id
        LEFT JOIN departments d ON d.id = e.department_id
        WHERE pm.project_id IN ({marks})
        ORDER BY e.full_name
        """,
        ids,
    )
    members = {}
    for row in cursor.fetchall():
        members.setdefault(row["project_id"], []).append({
            "id": row["id"],
            "fullName": row["full_name"],
            "employeeCode": row["employee_code"],
            "department": row["department"],
        })
    return [
        {
            "id": row["id"],
            "name": row["name"],
            "description": row["description"],
            "startDate": iso(row["start_date"]),
            "endDate": iso(row["end_date"]),
            "status": project_status(row["end_date"], today),
            "departments": departments.get(row["id"], []),
            "employees": members.get(row["id"], []),
            "projectManager": (
                {
                    "id": row["project_manager_id"],
                    "fullName": row["project_manager_name"],
                    "employeeCode": row["project_manager_code"],
                }
                if row.get("project_manager_id")
                else None
            ),
        }
        for row in rows
    ]


def employee_projects(cursor, employee_id):
    """Projects this employee belongs to, for the 360 profile."""
    items = load_projects(cursor, "all", employee_id, mine_only=True)
    if not items:
        return items
    cursor.execute("SHOW COLUMNS FROM project_members LIKE 'project_role'")
    if not cursor.fetchone():
        for item in items:
            item["projectRole"] = None
        return items
    ids = [item["id"] for item in items]
    marks = ", ".join(["%s"] * len(ids))
    cursor.execute(
        f"SELECT project_id, project_role FROM project_members WHERE employee_id = %s AND project_id IN ({marks})",
        [employee_id, *ids],
    )
    roles = {row["project_id"]: row["project_role"] for row in cursor.fetchall()}
    for item in items:
        item["projectRole"] = roles.get(item["id"])
    return items


def read_view():
    view = (request.args.get("view") or "all").strip().lower()
    return view if view in VIEWS else None


def parse_day(value):
    try:
        return date.fromisoformat(str(value))
    except (TypeError, ValueError):
        return None


def read_project_payload():
    payload = request.get_json(silent=True) or {}
    name = str(payload.get("name") or "").strip()[:120]
    description = str(payload.get("description") or "").strip()[:1000] or None
    start = parse_day(payload.get("startDate"))
    end_raw = payload.get("endDate")
    end = parse_day(end_raw) if end_raw else None
    department_ids = payload.get("departmentIds") or []
    employee_ids = payload.get("employeeIds") or []
    manager_raw = payload.get("projectManagerId")
    errors = {}
    if not name:
        errors["name"] = "Enter a project name."
    if not start:
        errors["startDate"] = "Choose a start date."
    if end_raw and not end:
        errors["endDate"] = "Enter a valid end date."
    if start and end and end < start:
        errors["endDate"] = "End date cannot be before the start date."
    if not isinstance(department_ids, list) or not department_ids:
        errors["departmentIds"] = "Choose at least one department."
    if not isinstance(employee_ids, list):
        errors["employeeIds"] = "Choose employees from the list."
    try:
        department_ids = [int(item) for item in department_ids]
        employee_ids = [int(item) for item in employee_ids]
        manager_id = int(manager_raw) if manager_raw not in (None, "") else None
    except (TypeError, ValueError):
        errors["departmentIds"] = "Choose departments from the list."
        department_ids, employee_ids, manager_id = [], [], None
    employee_ids = list(dict.fromkeys(employee_ids))
    if manager_id and manager_id not in employee_ids:
        employee_ids.append(manager_id)
    return {
        "name": name,
        "description": description,
        "start": start,
        "end": end,
        "departmentIds": list(dict.fromkeys(department_ids)),
        "employeeIds": employee_ids,
        "projectManagerId": manager_id,
    }, errors


def validate_links(cursor, data, errors):
    if data["departmentIds"]:
        marks = ", ".join(["%s"] * len(data["departmentIds"]))
        cursor.execute(f"SELECT id FROM departments WHERE id IN ({marks})", data["departmentIds"])
        found = {row["id"] for row in cursor.fetchall()}
        if found != set(data["departmentIds"]):
            errors["departmentIds"] = "Choose departments from the list."
    if data["employeeIds"]:
        marks = ", ".join(["%s"] * len(data["employeeIds"]))
        cursor.execute(f"SELECT id FROM employees WHERE id IN ({marks})", data["employeeIds"])
        found = {row["id"] for row in cursor.fetchall()}
        if found != set(data["employeeIds"]):
            errors["employeeIds"] = "Choose employees from the list."
    if data.get("projectManagerId"):
        cursor.execute(
            """
            SELECT 1 FROM employees
            WHERE id = %s AND employment_status IN ('Active', 'Probation')
            """,
            (data["projectManagerId"],),
        )
        if not cursor.fetchone():
            errors["projectManagerId"] = "Choose a project manager from the list."


def save_links(cursor, project_id, data):
    cursor.execute("DELETE FROM project_departments WHERE project_id = %s", (project_id,))
    cursor.execute("DELETE FROM project_members WHERE project_id = %s", (project_id,))
    for department_id in data["departmentIds"]:
        cursor.execute(
            "INSERT INTO project_departments (project_id, department_id) VALUES (%s, %s)",
            (project_id, department_id),
        )
    for employee_id in data["employeeIds"]:
        cursor.execute(
            "INSERT INTO project_members (project_id, employee_id) VALUES (%s, %s)",
            (project_id, employee_id),
        )
    cursor.execute(
        "UPDATE projects SET project_manager_id = %s WHERE id = %s",
        (data.get("projectManagerId"), project_id),
    )


@projects.get("/projects")
@require_auth
def list_my_projects():
    view = read_view()
    if not view:
        return jsonify({"error": "Choose all, ongoing, or past projects."}), 400
    employee_id = g.session["employee_id"]
    with db_cursor() as cursor:
        # All projects are company-wide. Ongoing and past are the employee's own.
        rows = load_projects(cursor, view, employee_id, mine_only=view != "all")
        if view == "all":
            for row in rows:
                row["projectManager"] = None
    return jsonify({"projects": rows, "view": view})


@projects.get("/hr/projects")
@require_hr
def list_hr_projects():
    view = read_view()
    if not view:
        return jsonify({"error": "Choose all, ongoing, or past projects."}), 400
    department_id = request.args.get("departmentId", type=int)
    with db_cursor() as cursor:
        rows = load_projects(cursor, view, department_id=department_id)
    return jsonify({"projects": rows, "view": view})


@projects.get("/hr/projects/options")
@require_hr
def project_options():
    with db_cursor() as cursor:
        cursor.execute("SELECT id, name FROM departments ORDER BY name")
        departments = cursor.fetchall()
        cursor.execute(
            """
            SELECT e.id, e.full_name AS name, e.employee_code AS code, d.name AS department
            FROM employees e
            LEFT JOIN departments d ON d.id = e.department_id
            WHERE e.employment_status IN ('Active', 'Probation')
            ORDER BY e.full_name
            """
        )
        people = cursor.fetchall()
    return jsonify({"departments": departments, "employees": people})


@projects.get("/hr/projects/<int:project_id>")
@require_hr
def get_hr_project(project_id):
    with db_cursor() as cursor:
        rows = [item for item in load_projects(cursor, "all") if item["id"] == project_id]
    if not rows:
        return jsonify({"error": "Project not found."}), 404
    return jsonify({"project": rows[0]})


@projects.post("/hr/projects")
@require_hr
def create_project():
    data, errors = read_project_payload()
    with db_cursor(commit=True) as cursor:
        ensure_projects()
        validate_links(cursor, data, errors)
        if errors:
            return jsonify({"error": "Check the project details.", "fields": errors}), 400
        cursor.execute(
            """
            INSERT INTO projects (name, description, start_date, end_date, created_by)
            VALUES (%s, %s, %s, %s, %s)
            """,
            (data["name"], data["description"], data["start"], data["end"], g.session["employee_id"]),
        )
        project_id = cursor.lastrowid
        save_links(cursor, project_id, data)
        project = next(item for item in load_projects(cursor, "all") if item["id"] == project_id)
    return jsonify({"project": project}), 201


@projects.put("/hr/projects/<int:project_id>")
@require_hr
def update_project(project_id):
    data, errors = read_project_payload()
    with db_cursor(commit=True) as cursor:
        ensure_projects()
        cursor.execute("SELECT id FROM projects WHERE id = %s FOR UPDATE", (project_id,))
        if not cursor.fetchone():
            return jsonify({"error": "Project not found."}), 404
        validate_links(cursor, data, errors)
        if errors:
            return jsonify({"error": "Check the project details.", "fields": errors}), 400
        cursor.execute(
            """
            UPDATE projects
            SET name = %s, description = %s, start_date = %s, end_date = %s
            WHERE id = %s
            """,
            (data["name"], data["description"], data["start"], data["end"], project_id),
        )
        save_links(cursor, project_id, data)
        project = next(item for item in load_projects(cursor, "all") if item["id"] == project_id)
    return jsonify({"project": project})
