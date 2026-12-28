"""HR administration routes. Every route here must use @require_hr."""
import os
from datetime import date
from pathlib import Path

from flask import Blueprint, g, jsonify, request, send_file

from auth import require_hr
from db import db_cursor
from employees import apply_value

hr = Blueprint("hr", __name__, url_prefix="/api/hr")

# Profile columns HR may change by approving a request, with their maximum length.
EDITABLE_COLUMNS = {
    "full_name": 120,
    "father_name": 120,
    "residential_address": 255,
    "contact_number": 40,
    "emergency_contact": 120,
}

# Who is counted: people who had joined by the chosen date and still work here.
ACTIVE_ON_DATE = "e.employment_status IN ('Active', 'Probation') AND (e.joining_date IS NULL OR e.joining_date <= %s)"


def upload_folder():
    return Path(__file__).resolve().parent / os.getenv("UPLOAD_FOLDER", "uploads")


def scope_date():
    try:
        return date.fromisoformat(request.args.get("date", ""))
    except ValueError:
        return date.today()


def department_filter():
    """SQL fragment and parameters for the optional departmentId query value."""
    department_id = request.args.get("departmentId", type=int)
    if department_id:
        return " AND e.department_id = %s", [department_id]
    return "", []


def iso(value):
    return value.isoformat() if value else None


@hr.get("/departments")
@require_hr
def departments():
    on_date = scope_date()
    with db_cursor() as cursor:
        cursor.execute(
            f"""
            SELECT d.id, d.name, COUNT(e.id) AS headcount
            FROM departments d
            LEFT JOIN employees e ON e.department_id = d.id AND {ACTIVE_ON_DATE}
            GROUP BY d.id, d.name
            ORDER BY d.id
            """,
            (on_date,),
        )
        rows = cursor.fetchall()
        cursor.execute(f"SELECT COUNT(*) AS total FROM employees e WHERE {ACTIVE_ON_DATE}", (on_date,))
        total = cursor.fetchone()["total"]
    return jsonify({"departments": rows, "total": total})


@hr.get("/overview")
@require_hr
def overview():
    where, params = department_filter()
    with db_cursor() as cursor:
        cursor.execute(
            f"""
            SELECT COUNT(*) AS headcount,
                   COALESCE(SUM(e.employment_status = 'Probation'), 0) AS probation
            FROM employees e
            WHERE {ACTIVE_ON_DATE}{where}
            """,
            [scope_date(), *params],
        )
        counts = cursor.fetchone()
        cursor.execute(
            f"""
            SELECT COUNT(*) AS pending
            FROM profile_update_requests r
            JOIN employees e ON e.id = r.employee_id
            WHERE r.status = 'Pending'{where}
            """,
            params,
        )
        pending = cursor.fetchone()["pending"]
        cursor.execute(
            f"""
            SELECT COUNT(*) AS waiting FROM attendance_queries q
            JOIN employees e ON e.id = q.employee_id
            WHERE q.status = 'Open'{where} AND (
              SELECT m.sender_id FROM attendance_query_messages m WHERE m.query_id = q.id ORDER BY m.id DESC LIMIT 1
            ) = q.employee_id
            """,
            params,
        )
        replies = cursor.fetchone()["waiting"]
        cursor.execute(
            f"""
            SELECT COUNT(*) AS pending
            FROM attendance_corrections r JOIN employees e ON e.id = r.employee_id
            WHERE r.status = 'Pending' AND r.employee_id <> %s{where}
            """,
            [g.session["employee_id"], *params],
        )
        corrections = cursor.fetchone()["pending"]
    return jsonify(
        {
            "headcount": counts["headcount"],
            "probation": int(counts["probation"]),
            "pendingProfileRequests": pending,
            "pendingCorrections": corrections,
            "queriesAwaitingReply": replies,
        }
    )


@hr.get("/employees")
@require_hr
def roster():
    where, params = department_filter()
    with db_cursor() as cursor:
        search = (request.args.get("search") or "").strip()
        if search:
            where += " AND (e.full_name LIKE %s OR e.employee_code LIKE %s OR e.official_email LIKE %s)"
            params.extend([f"%{search}%"] * 3)

        cursor.execute(
            f"""
            SELECT e.id, e.employee_code, e.full_name, e.designation,
                   e.reporting_manager, e.reporting_manager_2, e.employment_status, d.name AS department
            FROM employees e
            LEFT JOIN departments d ON d.id = e.department_id
            WHERE {ACTIVE_ON_DATE}{where}
            ORDER BY e.employee_code
            """,
            [scope_date(), *params],
        )
        rows = cursor.fetchall()
    return jsonify(
        {
            "employees": [
                {
                    "id": row["id"],
                    "employeeCode": row["employee_code"],
                    "fullName": row["full_name"],
                    "designation": row["designation"],
                    "department": row["department"],
                    "manager": " / ".join(name for name in (row["reporting_manager"], row["reporting_manager_2"]) if name) or None,
                    "status": row["employment_status"],
                }
                for row in rows
            ],
        }
    )


def clock(value):
    """HH:MM from a DATETIME, or from a TIME column (which arrives as a timedelta)."""
    if value is None:
        return None
    if hasattr(value, "hour"):
        return value.strftime("%H:%M")
    minutes = int(value.total_seconds()) // 60
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


def day(value):
    return value.strftime("%d %b %Y").lstrip("0") if value else None


def request_history(cursor, employee_id):
    """Everything this employee has asked for, newest first.

    HR decides profile, document and attendance correction requests.
    Leave and work from home are decided by the employee's manager.
    """
    history = []
    own = employee_id == g.session["employee_id"]

    def add(kind, row, reference, type_label, relevant_date, details, version=None,
            pending="Pending", file_name=None, warning=None):
        is_pending = row["status"] == pending
        history.append(
            {
                "kind": kind,
                "id": row["id"],
                "reference": reference,
                "type": type_label,
                "relevantDate": iso(relevant_date),
                "status": row["status"],
                "active": is_pending,
                "canDecide": is_pending and version is not None and not own,
                "needsManager": kind in ("leave", "wfh"),
                "version": version,
                "fileName": file_name,
                "warning": warning if is_pending else None,
                "comment": row.get("review_comment") or row.get("hr_comment"),
                "details": [{"label": label, "value": str(value)} for label, value in details if value],
                "createdAt": row["created_at"].isoformat(),
            }
        )

    for row in select_requests(cursor, "r.employee_id = %s", [employee_id]):
        item = profile_request_payload(row)
        add("profile", row, row["reference_code"], f"Profile update - {row['field_label']}", row["created_at"].date(),
            [("Field", row["field_label"]), ("Value when requested", row["current_value"] or "(empty)"),
             ("Requested value", row["requested_value"]), ("Reason", row["reason"])],
            version=item["version"], file_name=row["supporting_document"],
            warning=f"The record now reads \"{item['recordValue']}\", so this cannot be approved."
            if item["recordChanged"] else None)
    cursor.execute("SELECT * FROM leaves_data WHERE employee_id = %s", (employee_id,))
    for row in cursor.fetchall():
        add("leave", row, f"LR-{row['id']}", row["leave_type_label"], row["start_date"],
            [("From", day(row["start_date"])), ("To", day(row["end_date"])), ("Days", row["day_count"]),
             ("Duration", row["duration_type"]), ("Session", row["half_day_session"]),
             ("Description", row["description"])])
    cursor.execute("SELECT * FROM wfh_requests WHERE employee_id = %s", (employee_id,))
    for row in cursor.fetchall():
        add("wfh", row, f"WFH-{row['id']}", "Work From Home", row["start_date"],
            [("From", day(row["start_date"])), ("To", day(row["end_date"])), ("Login time", clock(row["login_time"])),
             ("Logout time", clock(row["logout_time"])), ("Break (minutes)", row["break_minutes"]),
             ("Description", row["description"])])
    cursor.execute("SELECT * FROM attendance_corrections WHERE employee_id = %s", (employee_id,))
    for row in cursor.fetchall():
        add("correction", row, f"AC-{row['id']}", "Attendance Correction", row["work_date"],
            [("Work date", day(row["work_date"])), ("Recorded punch in", clock(row["original_punch_in"])),
             ("Recorded punch out", clock(row["original_punch_out"])),
             ("Requested punch in", clock(row["requested_punch_in"])),
             ("Requested punch out", clock(row["requested_punch_out"])), ("Reason", row["reason"])],
            version="1")
    cursor.execute(
        """
        SELECT d.*, v.original_filename FROM documents d
        LEFT JOIN document_versions v ON v.document_id = d.id AND v.version_number = d.current_version
        WHERE d.employee_id = %s AND d.source = 'upload'
        """,
        (employee_id,),
    )
    for row in cursor.fetchall():
        add("document", row, row["reference_code"], f"Document - {row['document_name']}", row["created_at"].date(),
            [("Document", row["document_name"]), ("Category", row["category_label"]),
             ("Version", row["current_version"]), ("Description", row["description"])],
            version=str(row["current_version"]), pending="Pending verification", file_name=row["original_filename"])

    history.sort(key=lambda item: item["createdAt"], reverse=True)
    return history


@hr.get("/employees/<int:employee_id>")
@require_hr
def employee_profile(employee_id):
    with db_cursor() as cursor:
        cursor.execute(
            """
            SELECT e.*, d.name AS department
            FROM employees e
            LEFT JOIN departments d ON d.id = e.department_id
            WHERE e.id = %s
            """,
            (employee_id,),
        )
        row = cursor.fetchone()
        if not row:
            return jsonify({"error": "Employee not found."}), 404
        requests = request_history(cursor, employee_id)
        cursor.execute(
            """
            SELECT id, document_name, category_label, status
            FROM documents WHERE employee_id = %s
            ORDER BY created_at DESC, id DESC
            """,
            (employee_id,),
        )
        documents = cursor.fetchall()
        cursor.execute(
            """
            SELECT id, project_name, project_role, project_lead, start_date, end_date
            FROM project_assignments WHERE employee_id = %s
            ORDER BY start_date DESC
            """,
            (employee_id,),
        )
        projects = cursor.fetchall()

    return jsonify(
        {
            "employee": {
                "id": row["id"],
                "employeeCode": row["employee_code"],
                "fullName": row["full_name"],
                "initials": row["initials"] or "".join(part[0] for part in row["full_name"].split()[:2]).upper(),
                "fatherName": row["father_name"],
                "address": row["residential_address"],
                "officialEmail": row["official_email"],
                "phone": row["contact_number"],
                "emergencyContact": row["emergency_contact"],
                "level": row["employee_level"],
                "grade": row.get("employee_grade"),
                "designation": row["designation"],
                "department": row["department"],
                "manager": " / ".join(name for name in (row["reporting_manager"], row.get("reporting_manager_2")) if name) or None,
                "location": row["work_location"],
                "joiningDate": iso(row["joining_date"]),
                "status": row["employment_status"],
            },
            "requests": requests,
            "documents": [
                {
                    "id": item["id"],
                    "documentName": item["document_name"],
                    "category": item["category_label"],
                    "status": item["status"],
                }
                for item in documents
            ],
            "projects": [
                {
                    "id": item["id"],
                    "name": item["project_name"],
                    "role": item["project_role"],
                    "lead": item["project_lead"],
                    "startDate": iso(item["start_date"]),
                    "endDate": iso(item["end_date"]),
                    "status": "Completed" if item["end_date"] and item["end_date"] < date.today() else "Active",
                }
                for item in projects
            ],
        }
    )


@hr.get("/employees/<int:employee_id>/documents/<int:document_id>/file")
@require_hr
def employee_document_file(employee_id, document_id):
    with db_cursor() as cursor:
        cursor.execute(
            """
            SELECT v.original_filename, v.stored_filename
            FROM documents d
            JOIN document_versions v ON v.document_id = d.id AND v.version_number = d.current_version
            WHERE d.id = %s AND d.employee_id = %s
            """,
            (document_id, employee_id),
        )
        row = cursor.fetchone()
    if not row or not (upload_folder() / row["stored_filename"]).exists():
        return jsonify({"error": "Document file not found."}), 404
    return send_file(upload_folder() / row["stored_filename"], mimetype="application/pdf",
                     download_name=row["original_filename"])


def version_of(row):
    return (row["updated_at"] or row["created_at"]).isoformat()


def profile_request_payload(row):
    current = row["employee_current"]
    changed = (current or "") not in ((row["current_value"] or ""), row["requested_value"])
    return {
        "id": row["id"],
        "referenceCode": row["reference_code"],
        "employeeId": row["employee_id"],
        "employeeName": row["full_name"],
        "employeeCode": row["employee_code"],
        "fieldLabel": row["field_label"],
        "currentValue": row["current_value"],
        "requestedValue": row["requested_value"],
        "reason": row["reason"],
        "hasEvidence": bool(row["supporting_document"]),
        "status": row["status"],
        "recordChanged": changed,
        "recordValue": current,
        "createdAt": row["created_at"].isoformat(),
        "version": version_of(row),
    }


def select_requests(cursor, where, params):
    cursor.execute(
        f"""
        SELECT r.*, e.full_name, e.employee_code, e.father_name, e.residential_address,
               e.contact_number, e.emergency_contact
        FROM profile_update_requests r
        JOIN employees e ON e.id = r.employee_id
        WHERE {where}
        ORDER BY r.created_at, r.id
        """,
        params,
    )
    rows = cursor.fetchall()
    for row in rows:
        row["employee_current"] = row.get(row["field_key"])
    return rows


@hr.get("/profile-requests")
@require_hr
def profile_requests():
    where, params = department_filter()
    with db_cursor() as cursor:
        rows = select_requests(cursor, "r.status = 'Pending'" + where, params)
    return jsonify({"requests": [profile_request_payload(row) for row in rows]})


@hr.get("/profile-requests/<int:request_id>/evidence")
@require_hr
def profile_request_evidence(request_id):
    with db_cursor() as cursor:
        cursor.execute("SELECT supporting_document FROM profile_update_requests WHERE id = %s", (request_id,))
        row = cursor.fetchone()
    name = row and row["supporting_document"]
    if not name or not (upload_folder() / name).exists():
        return jsonify({"error": "No evidence file is attached."}), 404
    return send_file(upload_folder() / name, mimetype="application/pdf")


def decide_one(cursor, request_id, decision, comment, seen_version):
    """Apply one decision. Returns None on success, or the reason it was skipped."""
    cursor.execute("SELECT * FROM profile_update_requests WHERE id = %s FOR UPDATE", (request_id,))
    item = cursor.fetchone()
    if not item:
        return "Request not found."
    if item["status"] != "Pending":
        return f"Already {item['status'].lower()}."
    if item["employee_id"] == g.session["employee_id"]:
        return "You cannot decide your own request."
    if seen_version != version_of(item):
        return "The employee edited this request. Review the new value and decide again."

    if decision == "Approved":
        column = item["field_key"]
        # The column name goes into the SQL text, so it must come from our own list.
        if column not in EDITABLE_COLUMNS:
            return "This field cannot be changed."
        if len(item["requested_value"]) > EDITABLE_COLUMNS[column]:
            return "The new value is too long."
        cursor.execute(f"SELECT {column} AS value FROM employees WHERE id = %s FOR UPDATE", (item["employee_id"],))
        current = cursor.fetchone()["value"] or ""
        if current not in ((item["current_value"] or ""), item["requested_value"]):
            return "The record changed after this request was made. Reject it and ask for a new one."
        apply_value(cursor, item["employee_id"], column, item["requested_value"])

    verb = decision.lower()
    body = f"Your {item['field_label']} change was {verb}. {comment}".strip()[:200]
    cursor.execute(
        """
        UPDATE profile_update_requests
        SET status = %s, hr_comment = %s, reviewed_at = NOW(), reviewed_by = %s, title = %s, body = %s
        WHERE id = %s
        """,
        (decision, comment or None, g.session["employee_id"],
         f"Profile update {verb}", body, request_id),
    )
    return None


@hr.post("/profile-requests/decide")
@require_hr
def decide_profile_requests():
    """One endpoint for a single decision (one id) and a bulk decision (many ids)."""
    payload = request.get_json(silent=True) or {}
    ids = payload.get("ids")
    decision = payload.get("decision")
    comment = str(payload.get("comment") or "").strip()[:500]

    if not isinstance(ids, list) or not ids or not all(isinstance(item, int) for item in ids):
        return jsonify({"error": "Select at least one request."}), 400
    if decision not in ("Approved", "Rejected"):
        return jsonify({"error": "Choose approve or reject."}), 400
    if decision == "Rejected" and not comment:
        return jsonify({"error": "Enter a reason for rejection."}), 400

    versions = payload.get("versions")
    if not isinstance(versions, dict):
        versions = {}

    decided = []
    skipped = []
    with db_cursor(commit=True) as cursor:
        for request_id in sorted(set(ids)):
            reason = decide_one(cursor, request_id, decision, comment, versions.get(str(request_id)))
            if reason:
                skipped.append({"id": request_id, "reason": reason})
            else:
                decided.append(request_id)
    return jsonify({"decided": decided, "skipped": skipped})


def decide_document(cursor, document_id, decision, comment, seen_version):
    """Verify or reject an uploaded document. Returns None, or why it was skipped."""
    cursor.execute("SELECT * FROM documents WHERE id = %s AND source = 'upload' FOR UPDATE", (document_id,))
    item = cursor.fetchone()
    if not item:
        return "Request not found."
    if item["status"] != "Pending verification":
        return f"Already {item['status'].lower()}."
    if item["employee_id"] == g.session["employee_id"]:
        return "You cannot decide your own request."
    if str(seen_version) != str(item["current_version"]):
        return "A new version was uploaded. Review it and decide again."
    status = "Verified" if decision == "Approved" else decision
    cursor.execute(
        "UPDATE documents SET status = %s, hr_comment = %s, reviewed_by = %s, reviewed_at = NOW() WHERE id = %s",
        (status, comment or None, g.session["employee_id"], document_id),
    )
    cursor.execute(
        """
        INSERT INTO document_reviews (document_id, version_number, decision, comment, reviewed_by, reviewed_at)
        VALUES (%s, %s, %s, %s, %s, NOW())
        """,
        (document_id, item["current_version"], status, comment or None, g.session["employee_id"]),
    )
    return None


@hr.post("/requests/decide")
@require_hr
def decide_requests():
    """Approve or reject a mix of profile and document requests."""
    payload = request.get_json(silent=True) or {}
    items = payload.get("items")
    decision = payload.get("decision")
    comment = str(payload.get("comment") or "").strip()[:500]
    from approvals import decide as decide_timed

    def decide_correction(cursor, request_id, decision, comment, seen_version):
        return decide_timed(cursor, "correction", request_id, decision, comment, g.session["employee_id"],
                            lambda cursor, employee_id: True)

    deciders = {"profile": decide_one, "document": decide_document, "correction": decide_correction}

    if not isinstance(items, list) or not items or not all(
        isinstance(item, dict) and item.get("kind") in deciders and isinstance(item.get("id"), int) for item in items
    ):
        return jsonify({"error": "Select at least one request."}), 400
    resubmit = decision == "Resubmission requested" and all(item["kind"] == "document" for item in items)
    if decision not in ("Approved", "Rejected") and not resubmit:
        return jsonify({"error": "Choose approve or reject."}), 400
    if decision != "Approved" and not comment:
        return jsonify({"error": "Enter a reason."}), 400

    decided = []
    skipped = []
    with db_cursor(commit=True) as cursor:
        for item in items:
            reason = deciders[item["kind"]](cursor, item["id"], decision, comment, item.get("version"))
            if reason:
                skipped.append({"kind": item["kind"], "id": item["id"], "reason": reason})
            else:
                decided.append({"kind": item["kind"], "id": item["id"]})
    return jsonify({"decided": decided, "skipped": skipped})
