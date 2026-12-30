import os
import uuid
from calendar import monthrange
from datetime import date, datetime, time, timedelta
from pathlib import Path

import bcrypt
from dotenv import load_dotenv
from flask import Flask, g, jsonify, request, send_file
from flask_cors import CORS
from werkzeug.utils import secure_filename

from attendance import attendance, attendance_notifications
from attendance_rules import (
    leave_balances,
    format_clock,
    month_bounds,
    can_edit_punches,
    build_day_payload,
    load_month_context,
    find_leave_for_day,
    find_wfh_for_day,
    approved_full_day_leave,
    balance_year_for_leave,
    future_year_leave_error,
)
from auth import ACTIVE_STATUSES, hr_access, require_auth, utcnow
from db import db_cursor
from documents_hr import current_handbook, documents_hr, policy_notifications, send_pdf
from employees import (
    apply_due_employee_changes,
    change_notifications,
    employees,
    ensure_skip_line_manager,
    profile_information,
)
from setup_career import load_career
from approvals import approvals, is_ceo
from hr import EDITABLE_COLUMNS, hr
from projects import projects
from review_notifications import HR_TYPES, REVIEW_TYPES, hr_notifications, manager_notifications
from uploads_util import read_pdf, store_pdf

load_dotenv()

app = Flask(__name__)
app.json.sort_keys = False
app.register_blueprint(hr)
app.register_blueprint(employees)
app.register_blueprint(attendance)
app.register_blueprint(documents_hr)
app.register_blueprint(approvals)
app.register_blueprint(projects)
CORS(app, origins=[os.getenv("CORS_ORIGIN", "http://localhost:4200")], supports_credentials=True)

UPLOAD_FOLDER = Path(__file__).resolve().parent / os.getenv("UPLOAD_FOLDER", "uploads")
UPLOAD_FOLDER.mkdir(parents=True, exist_ok=True)
SESSION_HOURS = int(os.getenv("SESSION_HOURS", "8"))
ALLOWED_EXTENSIONS = {"pdf"}
MAX_DOCUMENT_BYTES = 10 * 1024 * 1024
DOCUMENT_FOLDER = UPLOAD_FOLDER / "documents"
HANDBOOK_FOLDER = UPLOAD_FOLDER / "handbook"
DOCUMENT_FOLDER.mkdir(parents=True, exist_ok=True)
HANDBOOK_FOLDER.mkdir(parents=True, exist_ok=True)
PHOTO_FOLDER = UPLOAD_FOLDER / "photos"
PHOTO_FOLDER.mkdir(parents=True, exist_ok=True)
MAX_PHOTO_BYTES = 2 * 1024 * 1024

PROFILE_FIELDS = {
    "full_name": "Full name",
    "father_name": "Father's name",
    "residential_address": "Residential address",
    "contact_number": "Contact number",
    "emergency_contact": "Emergency contact",
}

def lookup(table):
    """{key: label} from a dropdown table. `table` is only ever a name written in this file."""
    with db_cursor() as cursor:
        cursor.execute(f"SELECT type_key, label FROM {table} ORDER BY sort_order")
        return {row["type_key"]: row["label"] for row in cursor.fetchall()}


def employee_payload(row):
    joining = row["joining_date"]
    joining_label = joining.strftime("%d %b %Y").lstrip("0") if joining else ""
    reports = direct_reports(row["id"])
    return {
        "id": row["id"],
        "employeeCode": row["employee_code"],
        "fullName": row["full_name"],
        "fatherName": row["father_name"],
        "residentialAddress": row["residential_address"],
        "officialEmail": row["official_email"],
        "contactNumber": row["contact_number"],
        "emergencyContact": row["emergency_contact"],
        "designation": row["designation"],
        "employeeLevel": row["employee_level"],
        "employeeGrade": row.get("employee_grade"),
        "department": row["department_name"],
        "role": row["role"],
        "hrAccess": hr_access(row["role"], row["department_name"], row["employment_status"]),
        "canApprove": row["role"] in ("manager", "ceo") or bool(reports),
        "mustChangePassword": bool(row.get("must_change_password")),
        "joiningDate": joining.isoformat() if joining else None,
        "joiningDateLabel": joining_label,
        "employmentStatus": row["employment_status"],
        "reportingManager": " / ".join(name for name in (row["reporting_manager"], row.get("reporting_manager_2")) if name) or None,
        "reportingManagers": [name for name in (row["reporting_manager"], row.get("reporting_manager_2")) if name],
        "skipLineManager": row.get("skip_line_manager"),
        "directReports": reports,
        "workLocation": row["work_location"],
        "workMode": row.get("work_mode"),
        "initials": row["initials"] or "".join(part[0] for part in row["full_name"].split()[:2]).upper(),
        "hasPhoto": bool(row.get("photo_path")),
        "employeeIdLevelLabel": " / ".join(
            part for part in [row["employee_code"], row["employee_level"], row.get("employee_grade")] if part
        ),
        "joiningStatusLabel": " / ".join(part for part in [joining_label, row["employment_status"]] if part),
    }


def field_value(employee, field_key):
    mapping = {
        "full_name": employee["fullName"],
        "father_name": employee["fatherName"],
        "residential_address": employee["residentialAddress"],
        "contact_number": employee["contactNumber"],
        "emergency_contact": employee["emergencyContact"],
    }
    return mapping.get(field_key)


def has_reports(employee_id):
    return bool(direct_reports(employee_id))


def direct_reports(employee_id):
    with db_cursor() as cursor:
        cursor.execute(
            """
            SELECT id, full_name, designation, initials
            FROM employees
            WHERE (manager_id = %s OR manager_id_2 = %s)
              AND employment_status IN ('Active', 'Probation')
            ORDER BY full_name
            """,
            (employee_id, employee_id),
        )
        rows = cursor.fetchall()
    return [
        {
            "id": row["id"],
            "fullName": row["full_name"],
            "designation": row["designation"],
            "initials": row["initials"]
            or "".join(part[0] for part in row["full_name"].split()[:2]).upper(),
        }
        for row in rows
    ]


def fetch_employee(employee_id):
    ensure_skip_line_manager()
    with db_cursor() as cursor:
        cursor.execute(
            """
            SELECT e.*, d.name AS department_name, c.must_change_password
            FROM employees e
            LEFT JOIN departments d ON d.id = e.department_id
            LEFT JOIN employee_credentials c ON c.employee_id = e.id
            WHERE e.id = %s
            """,
            (employee_id,),
        )
        return cursor.fetchone()


@app.get("/api/health")
def health():
    try:
        with db_cursor() as cursor:
            cursor.execute("SELECT 1 AS ok")
            cursor.fetchone()
        return jsonify({"status": "ok", "database": "connected"})
    except Exception as exc:
        return jsonify({"status": "error", "database": str(exc)}), 500


@app.post("/api/auth/login")
def login():
    payload = request.get_json(silent=True) or {}
    email = (payload.get("email") or "").strip().lower()
    password = payload.get("password") or ""
    if not email or not password:
        return jsonify({"error": "Official email and password are required."}), 400

    apply_due_employee_changes()
    with db_cursor(commit=True) as cursor:
        cursor.execute(
            """
            SELECT e.*, d.name AS department_name, c.password_hash, c.failed_attempts, c.locked_until,
                   c.must_change_password
            FROM employees e
            LEFT JOIN departments d ON d.id = e.department_id
            JOIN employee_credentials c ON c.employee_id = e.id
            WHERE e.official_email = %s
            """,
            (email,),
        )
        row = cursor.fetchone()
        if not row:
            return jsonify({"error": "The official email or password is incorrect."}), 401

        if row["locked_until"] and row["locked_until"] > utcnow():
            return jsonify({"error": "This account is locked. Contact IT support."}), 423

        if not bcrypt.checkpw(password.encode("utf-8"), row["password_hash"].encode("utf-8")):
            attempts = row["failed_attempts"] + 1
            locked_until = utcnow() + timedelta(minutes=15) if attempts >= 5 else None
            cursor.execute(
                """
                UPDATE employee_credentials
                SET failed_attempts = %s, locked_until = %s
                WHERE employee_id = %s
                """,
                (attempts, locked_until, row["id"]),
            )
            if locked_until:
                return jsonify({"error": "This account is locked. Contact IT support."}), 423
            return jsonify({"error": "The official email or password is incorrect."}), 401

        if row["employment_status"] not in ACTIVE_STATUSES:
            return jsonify({"error": "This account is inactive. Contact HR."}), 403

        cursor.execute(
            "UPDATE employee_credentials SET failed_attempts = 0, locked_until = NULL WHERE employee_id = %s",
            (row["id"],),
        )
        token = str(uuid.uuid4())
        expires_at = utcnow() + timedelta(hours=SESSION_HOURS)
        cursor.execute(
            "INSERT INTO sessions (id, employee_id, expires_at) VALUES (%s, %s, %s)",
            (token, row["id"], expires_at),
        )

    return jsonify(
        {
            "token": token,
            "expiresAt": expires_at.isoformat() + "Z",
            "employee": employee_payload(row),
        }
    )


@app.post("/api/auth/logout")
@require_auth
def logout():
    with db_cursor(commit=True) as cursor:
        cursor.execute(
            "UPDATE sessions SET revoked_at = %s WHERE id = %s",
            (utcnow(), g.session["id"]),
        )
    return jsonify({"ok": True})


@app.get("/api/auth/me")
@require_auth
def me():
    employee = fetch_employee(g.session["employee_id"])
    if not employee:
        return jsonify({"error": "Employee record not found."}), 404
    return jsonify({"employee": employee_payload(employee)})


@app.post("/api/auth/forgot-password")
def forgot_password():
    payload = request.get_json(silent=True) or {}
    email = (payload.get("email") or "").strip().lower()
    if not email:
        return jsonify({"error": "Official email is required."}), 400
    return jsonify(
        {
            "ok": True,
            "message": "If this official email is registered, IT will complete a secure reset. Passwords are never emailed.",
        }
    )


@app.get("/api/career-graph")
@require_auth
def career_graph():
    employee = fetch_employee(g.session["employee_id"])
    if not employee:
        return jsonify({"error": "Employee record not found."}), 404
    with db_cursor() as cursor:
        grades = load_career(cursor)
    return jsonify({
        "grades": grades,
        "current": {
            "level": employee["employee_level"],
            "grade": employee.get("employee_grade"),
            "designation": employee["designation"],
            "department": employee.get("department_name"),
        },
    })


@app.get("/api/employees/me")
@require_auth
def employee_me():
    employee = fetch_employee(g.session["employee_id"])
    if not employee:
        return jsonify({"error": "Employee record not found."}), 404
    return jsonify({"employee": employee_payload(employee), "fields": PROFILE_FIELDS})


@app.get("/api/employees/me/profile")
@require_auth
def employee_profile_360():
    with db_cursor() as cursor:
        profile = profile_information(cursor, g.session["employee_id"])
    if not profile:
        return jsonify({"error": "Employee record not found."}), 404
    return jsonify(profile)


def photo_kind(data):
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg", "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png", "image/png"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp", "image/webp"
    return None, None


@app.get("/api/employees/me/photo")
@require_auth
def my_photo():
    employee = fetch_employee(g.session["employee_id"])
    path = UPLOAD_FOLDER / (employee.get("photo_path") or "") if employee else None
    if not employee or not employee.get("photo_path") or not path.is_file():
        return jsonify({"error": "No profile photo."}), 404
    suffix = path.suffix.lower()
    mime = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}.get(suffix, "application/octet-stream")
    return send_file(path, mimetype=mime)


@app.post("/api/employees/me/photo")
@require_auth
def upload_my_photo():
    upload = request.files.get("photo")
    if not upload or not upload.filename:
        return jsonify({"error": "Choose a photo."}), 400
    data = upload.read()
    if not data:
        return jsonify({"error": "Choose a photo."}), 400
    if len(data) > MAX_PHOTO_BYTES:
        return jsonify({"error": "Photos must be 2 MB or smaller."}), 400
    extension, _mime = photo_kind(data)
    if not extension:
        return jsonify({"error": "Use a JPG, PNG, or WebP photo."}), 400

    employee_id = g.session["employee_id"]
    stored = f"photos/{employee_id}.{extension}"
    target = UPLOAD_FOLDER / stored
    employee = fetch_employee(employee_id)
    previous = employee.get("photo_path") if employee else None
    target.write_bytes(data)
    if previous and previous != stored:
        old = UPLOAD_FOLDER / previous
        if old.is_file():
            old.unlink()
    with db_cursor(commit=True) as cursor:
        cursor.execute("UPDATE employees SET photo_path = %s WHERE id = %s", (stored, employee_id))
    return jsonify({"ok": True, "employee": employee_payload(fetch_employee(employee_id))})


def read_profile_request_form():
    """Validated (requested_value, reason, stored_evidence_name, error)."""
    field_key = (request.form.get("fieldKey") or "").strip()
    requested_value = (request.form.get("requestedValue") or "").strip()
    reason = (request.form.get("reason") or "").strip()
    document = request.files.get("document")
    if field_key not in PROFILE_FIELDS:
        return None, None, None, "Choose a valid field to update."
    if not requested_value:
        return None, None, None, "Enter the requested new value."
    if len(requested_value) > EDITABLE_COLUMNS[field_key]:
        return None, None, None, f"{PROFILE_FIELDS[field_key]} is too long."
    if not reason:
        return None, None, None, "Enter a reason for change."
    if requested_value == (fetch_employee(g.session["employee_id"])[field_key] or ""):
        return None, None, None, "The new value is the same as the current one."
    stored_name = None
    if document and document.filename:
        extension = document.filename.rsplit(".", 1)[-1].lower() if "." in document.filename else ""
        if extension not in ALLOWED_EXTENSIONS:
            return None, None, None, "Supporting documents must be PDF files."
        stored_name = f"{uuid.uuid4().hex}_{secure_filename(document.filename)}"
        document.save(UPLOAD_FOLDER / stored_name)
    return requested_value, reason, stored_name, None


@app.post("/api/profile-update-requests")
@require_auth
def create_profile_update_request():
    field_key = (request.form.get("fieldKey") or "").strip()
    requested_value, reason, stored_name, error = read_profile_request_form()
    if error:
        return jsonify({"error": error}), 400

    employee_id = g.session["employee_id"]
    reference = f"PUR-{utcnow().strftime('%Y%m%d')}-{uuid.uuid4().hex[:6].upper()}"
    with db_cursor(commit=True) as cursor:
        cursor.execute(f"SELECT {field_key} AS value FROM employees WHERE id = %s", (employee_id,))
        current_value = cursor.fetchone()["value"]
        cursor.execute(
            """
            INSERT INTO profile_update_requests (
              reference_code, employee_id, title, body, field_key, field_label, current_value,
              requested_value, reason, supporting_document, status
            ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'Pending')
            """,
            (
                reference,
                employee_id,
                "Profile update submitted",
                "The request was submitted to HR. The verified profile stays unchanged until approval.",
                field_key,
                PROFILE_FIELDS[field_key],
                current_value,
                requested_value,
                reason,
                stored_name,
            ),
        )

    return jsonify(
        {
            "ok": True,
            "referenceCode": reference,
            "status": "Pending",
            "message": "The request was submitted to HR. The verified profile stays unchanged until approval.",
        }
    ), 201


@app.put("/api/profile-update-requests/<int:request_id>")
@require_auth
def edit_profile_update_request(request_id):
    field_key = (request.form.get("fieldKey") or "").strip()
    requested_value, reason, stored_name, error = read_profile_request_form()
    if error:
        return jsonify({"error": error}), 400

    employee_id = g.session["employee_id"]
    ensure_profile_edits_table()
    with db_cursor(commit=True) as cursor:
        cursor.execute(
            "SELECT * FROM profile_update_requests WHERE id = %s AND employee_id = %s FOR UPDATE",
            (request_id, employee_id),
        )
        item = cursor.fetchone()
        if not item or item["field_key"] != field_key:
            return jsonify({"error": "Request not found."}), 404
        if item["status"] != "Pending":
            return jsonify({"error": f"This request is already {item['status'].lower()} and can no longer be edited."}), 409
        if requested_value == item["requested_value"] and reason == item["reason"] and not stored_name:
            return jsonify({"error": "Change the requested value, reason or document before updating."}), 400

        cursor.execute(
            "SELECT * FROM profile_update_edits WHERE request_id = %s ORDER BY id DESC LIMIT 1",
            (request_id,),
        )
        last_edit = cursor.fetchone()
        if last_edit:
            previous_title = PROFILE_EDIT_TITLE
            previous_body = profile_edit_body(last_edit, item["field_label"])
            previous_at = last_edit["created_at"]
        else:
            previous_title = profile_notification_title(item)
            previous_body = profile_notification_body(item)
            previous_at = item["updated_at"] or item["created_at"]
        cursor.execute(
            """
            INSERT INTO profile_update_edits (
              request_id, employee_id, previous_title, previous_body, previous_at,
              previous_value, new_value, previous_reason, new_reason, document_changed
            ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (request_id, employee_id, previous_title, previous_body, previous_at,
             item["requested_value"], requested_value, item["reason"], reason, 1 if stored_name else 0),
        )
        # The original notification keeps its title and body. updated_at still marks a new version for HR.
        cursor.execute(
            f"""
            UPDATE profile_update_requests
            SET requested_value = %s, reason = %s,
                supporting_document = COALESCE(%s, supporting_document),
                current_value = (SELECT {field_key} FROM employees WHERE id = %s),
                updated_at = NOW(6)
            WHERE id = %s
            """,
            (requested_value, reason, stored_name, employee_id, request_id),
        )
    return jsonify(
        {
            "ok": True,
            "referenceCode": item["reference_code"],
            "status": "Pending",
            "message": "Your pending request was updated.",
        }
    )


@app.get("/api/profile-update-requests")
@require_auth
def list_profile_update_requests():
    with db_cursor() as cursor:
        cursor.execute(
            """
            SELECT id, field_key, reference_code, field_label, current_value, requested_value, reason,
                   supporting_document, status, hr_comment, created_at
            FROM profile_update_requests
            WHERE employee_id = %s
            ORDER BY created_at DESC
            """,
            (g.session["employee_id"],),
        )
        rows = cursor.fetchall()
    return jsonify(
        {
            "requests": [
                {
                    "id": row["id"],
                    "fieldKey": row["field_key"],
                    "referenceCode": row["reference_code"],
                    "fieldLabel": row["field_label"],
                    "currentValue": row["current_value"],
                    "requestedValue": row["requested_value"],
                    "reason": row["reason"],
                    "supportingDocument": row["supporting_document"],
                    "status": row["status"],
                    "hrComment": row["hr_comment"],
                    "createdAt": row["created_at"].isoformat(),
                }
                for row in rows
            ]
        }
    )


def notification_item(request_type, request_id, title, body, related_record, created_at):
    return {
        "id": f"{request_type}-{request_id}",
        "requestType": request_type,
        "title": title,
        "body": body,
        "relatedRecord": related_record,
        "createdAt": created_at.isoformat(),
        "relatedRequestId": request_id,
        "actionLabel": "View Request",
    }


def request_notification_title(name, status):
    return f"{name} {'submitted' if status == 'Pending' else status.lower()}"


def leave_notification_body(row):
    session = f" ({row['half_day_session']})" if row["half_day_session"] else ""
    description = f" {row['description']}" if row["description"] else ""
    comment = f" {row['review_comment']}" if row.get("review_comment") else ""
    return (
        f"{row['leave_type_label']} from {row['start_date'].isoformat()} to {row['end_date'].isoformat()} "
        f"({row['duration_type']}{session}) is {row['status']}.{description}{comment}"
    )


def wfh_notification_body(row):
    description = f" {row['description']}" if row["description"] else ""
    comment = f" {row['review_comment']}" if row.get("review_comment") else ""
    return (
        f"Work from home from {row['start_date'].isoformat()} to {row['end_date'].isoformat()}, "
        f"{format_clock(row['login_time'])} to {format_clock(row['logout_time'])}, is {row['status']}.{description}{comment}"
    )


def correction_notification_body(row):
    requested_in = format_clock(row["requested_punch_in"]) or "—"
    requested_out = format_clock(row["requested_punch_out"]) or "—"
    reason = f" {row['reason']}" if row["reason"] else ""
    comment = f" {row['review_comment']}" if row.get("review_comment") else ""
    return (
        f"Attendance correction for {row['work_date'].isoformat()} requests punch in {requested_in} "
        f"and punch out {requested_out}. Status: {row['status']}.{reason}{comment}"
    )


def document_notification_title(row):
    if row["status"] == "Verified":
        return "Document verified"
    if row["status"] == "Resubmission requested":
        return "Document resubmission requested"
    if row["status"] == "Rejected":
        return "Document rejected"
    return "Document request submitted"


def document_notification_body(row):
    comment = f" {row['hr_comment']}" if row.get("hr_comment") else ""
    description = f" {row['description']}" if row.get("description") else ""
    return (
        f"{row['document_name']} is {row['status']}.{description}{comment}"
    )


def profile_notification_title(row):
    return row["title"] or "Profile update submitted"


def profile_notification_body(row):
    return row["body"] or "The request was submitted to HR. The verified profile stays unchanged until approval."


PROFILE_EDIT_TITLE = "Profile update edited"
_profile_edits_ready = False


def ensure_profile_edits_table():
    global _profile_edits_ready
    if _profile_edits_ready:
        return
    with db_cursor(commit=True) as cursor:
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS profile_update_edits (
              id INT AUTO_INCREMENT PRIMARY KEY,
              request_id INT NOT NULL,
              employee_id INT NOT NULL,
              previous_title VARCHAR(100) NOT NULL,
              previous_body TEXT NOT NULL,
              previous_at DATETIME(6) NOT NULL,
              previous_value TEXT NOT NULL,
              new_value TEXT NOT NULL,
              previous_reason VARCHAR(500) NOT NULL,
              new_reason VARCHAR(500) NOT NULL,
              document_changed TINYINT(1) NOT NULL DEFAULT 0,
              created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
              CONSTRAINT fk_profile_edits_request
                FOREIGN KEY (request_id) REFERENCES profile_update_requests(id)
                ON DELETE CASCADE
            )
            """
        )
    _profile_edits_ready = True


def profile_edit_changes(edit):
    changes = []
    if edit["previous_value"] != edit["new_value"]:
        changes.append({"label": "Requested value", "before": edit["previous_value"], "after": edit["new_value"]})
    if edit["previous_reason"] != edit["new_reason"]:
        changes.append({"label": "Reason", "before": edit["previous_reason"], "after": edit["new_reason"]})
    if edit["document_changed"]:
        changes.append({"label": "Supporting document", "before": "", "after": "A new document was attached."})
    return changes


def profile_edit_body(edit, field_label):
    parts = [f"Your {field_label} request was edited and sent back for HR review."]
    for change in profile_edit_changes(edit):
        if change["before"]:
            parts.append(f"{change['label']}: {change['before']} → {change['after']}.")
        else:
            parts.append(change["after"])
    return " ".join(parts)


PROFILE_EDIT_QUERY = """
    SELECT e.*, r.reference_code, r.field_label, r.status
    FROM profile_update_edits e
    JOIN profile_update_requests r ON r.id = e.request_id
    WHERE e.employee_id = %s
"""


def session_is_hr():
    session = g.session
    return hr_access(session["role"], session["department_name"], session["employment_status"])


def review_notification_item(review):
    return {
        "id": review["notificationId"],
        "requestType": review["requestType"],
        "title": review["title"],
        "body": review["body"],
        "relatedRecord": review["relatedRecord"],
        "createdAt": review["createdAt"],
        "relatedRequestId": review["id"],
        "actionLabel": "View Request",
    }


def notification_list(employee_id, items):
    items.sort(key=lambda item: item["createdAt"], reverse=True)
    with db_cursor() as cursor:
        cursor.execute("SELECT notification_id FROM notification_reads WHERE employee_id = %s", (employee_id,))
        read_ids = {row["notification_id"] for row in cursor.fetchall()}
    for item in items:
        item["read"] = item["id"] in read_ids
    unread = sum(1 for item in items if not item["read"])
    return jsonify({"notifications": items, "unread": unread})


@app.get("/api/notifications")
@require_auth
def list_notifications():
    employee_id = g.session["employee_id"]
    items = []
    ensure_profile_edits_table()
    if request.args.get("portal") == "hr":
        if not session_is_hr():
            return jsonify({"error": "HR access only."}), 403
        with db_cursor() as cursor:
            items = [review_notification_item(review) for review in hr_notifications(cursor, employee_id)]
        return notification_list(employee_id, items)
    with db_cursor() as cursor:
        cursor.execute(PROFILE_EDIT_QUERY, (employee_id,))
        edits = cursor.fetchall()
        original_times = {}
        for edit in sorted(edits, key=lambda item: item["id"]):
            original_times.setdefault(edit["request_id"], edit["previous_at"])
        for edit in edits:
            items.append(
                notification_item(
                    "profileedit",
                    edit["id"],
                    PROFILE_EDIT_TITLE,
                    profile_edit_body(edit, edit["field_label"]),
                    edit["reference_code"],
                    edit["created_at"],
                )
            )

        cursor.execute(
            """
            SELECT id, title, body, created_at, updated_at, reviewed_at, reference_code
            FROM profile_update_requests
            WHERE employee_id = %s
            """,
            (employee_id,),
        )
        for row in cursor.fetchall():
            items.append(
                notification_item(
                    "profile",
                    row["id"],
                    profile_notification_title(row),
                    profile_notification_body(row),
                    row["reference_code"],
                    row["reviewed_at"]
                    or original_times.get(row["id"])
                    or row["updated_at"]
                    or row["created_at"],
                )
            )

        cursor.execute(
            """
            SELECT id, leave_type_label, start_date, end_date, duration_type, half_day_session,
                   description, status, review_comment, created_at
            FROM leaves_data
            WHERE employee_id = %s
            """,
            (employee_id,),
        )
        for row in cursor.fetchall():
            items.append(
                notification_item(
                    "leave",
                    row["id"],
                    request_notification_title("Leave request", row["status"]),
                    leave_notification_body(row),
                    f"LR-{row['id']}",
                    row["created_at"],
                )
            )

        cursor.execute(
            """
            SELECT id, start_date, end_date, login_time, logout_time, description, status, review_comment, created_at
            FROM wfh_requests
            WHERE employee_id = %s
            """,
            (employee_id,),
        )
        for row in cursor.fetchall():
            items.append(
                notification_item(
                    "wfh",
                    row["id"],
                    request_notification_title("Work from home request", row["status"]),
                    wfh_notification_body(row),
                    f"WFH-{row['id']}",
                    row["created_at"],
                )
            )

        cursor.execute(
            """
            SELECT id, work_date, requested_punch_in, requested_punch_out, reason, status, review_comment, created_at
            FROM attendance_corrections
            WHERE employee_id = %s
            """,
            (employee_id,),
        )
        for row in cursor.fetchall():
            items.append(
                notification_item(
                    "correction",
                    row["id"],
                    request_notification_title("Attendance correction", row["status"]),
                    correction_notification_body(row),
                    f"AC-{row['id']}",
                    row["created_at"],
                )
            )

        cursor.execute(
            """
            SELECT id, reference_code, document_name, description, status, hr_comment, updated_at AS created_at
            FROM documents
            WHERE employee_id = %s
              AND source = 'upload'
            """,
            (employee_id,),
        )
        for row in cursor.fetchall():
            items.append(
                notification_item(
                    "document",
                    row["id"],
                    document_notification_title(row),
                    document_notification_body(row),
                    row["reference_code"],
                    row["created_at"],
                )
            )

    with db_cursor() as cursor:
        for change in change_notifications(cursor, employee_id):
            items.append(
                notification_item(
                    "hrchange",
                    change["id"],
                    change["title"],
                    change["body"],
                    change["reference"],
                    change["createdAt"],
                )
            )

    with db_cursor() as cursor:
        for note in attendance_notifications(cursor, employee_id) + policy_notifications(cursor, employee_id):
            items.append(notification_item(*note))
        items.extend(review_notification_item(review) for review in manager_notifications(cursor, employee_id))

    return notification_list(employee_id, items)


def save_notification_reads(cursor, employee_id, notification_ids, read):
    for notification_id in notification_ids:
        key = str(notification_id)[:40]
        if not key:
            continue
        if read:
            cursor.execute(
                "INSERT IGNORE INTO notification_reads (employee_id, notification_id) VALUES (%s, %s)",
                (employee_id, key),
            )
        else:
            cursor.execute(
                "DELETE FROM notification_reads WHERE employee_id = %s AND notification_id = %s",
                (employee_id, key),
            )


@app.post("/api/notifications/read")
@require_auth
def mark_notifications():
    payload = request.get_json(silent=True) or {}
    ids = payload.get("ids")
    if not isinstance(ids, list) or not ids:
        return jsonify({"error": "Select at least one notification."}), 400
    read = bool(payload.get("read", True))
    with db_cursor(commit=True) as cursor:
        save_notification_reads(cursor, g.session["employee_id"], ids, read)
    return jsonify({"ok": True, "read": read})


@app.post("/api/notifications/<notification_id>/read")
@require_auth
def mark_notification(notification_id):
    payload = request.get_json(silent=True) or {}
    read = bool(payload.get("read", True))
    with db_cursor(commit=True) as cursor:
        save_notification_reads(cursor, g.session["employee_id"], [notification_id], read)
    return jsonify({"ok": True, "read": read})


@app.post("/api/auth/change-password")
@require_auth
def change_password():
    payload = request.get_json(silent=True) or {}
    current = payload.get("currentPassword") or ""
    new = payload.get("newPassword") or ""
    if len(new) < 8:
        return jsonify({"error": "The new password must be at least 8 characters."}), 400
    if new == current:
        return jsonify({"error": "Choose a password that is different from the current one."}), 400
    employee_id = g.session["employee_id"]
    with db_cursor(commit=True) as cursor:
        cursor.execute("SELECT password_hash FROM employee_credentials WHERE employee_id = %s", (employee_id,))
        row = cursor.fetchone()
        if not row or not bcrypt.checkpw(current.encode("utf-8"), row["password_hash"].encode("utf-8")):
            return jsonify({"error": "The current password is incorrect."}), 400
        hashed = bcrypt.hashpw(new.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
        cursor.execute(
            """
            UPDATE employee_credentials
            SET password_hash = %s, must_change_password = 0, password_updated_at = NOW()
            WHERE employee_id = %s
            """,
            (hashed, employee_id),
        )
    return jsonify({"ok": True})


@app.get("/api/profile-update-requests/<int:request_id>")
@require_auth
def view_update_notification(request_id):
    with db_cursor() as cursor:
        cursor.execute(
            """
            SELECT id, title, body, reference_code, status, created_at
            FROM profile_update_requests
            WHERE employee_id = %s
              AND id = %s
            """,
            (g.session["employee_id"], request_id),
        )
        row = cursor.fetchone()
    if not row:
        return jsonify({"error": "Request not found."}), 404
    return jsonify(
        {
            "id": row["id"],
            "requestType": "profile",
            "title": profile_notification_title(row),
            "body": profile_notification_body(row),
            "relatedRecord": row["reference_code"],
            "status": row["status"],
            "createdAt": row["created_at"].isoformat(),
        }
    )


@app.get("/api/notifications/<request_type>/<int:request_id>")
@require_auth
def view_notification_request(request_type, request_id):
    employee_id = g.session["employee_id"]
    queries = {
        "profile": """
            SELECT id, title, body, reference_code, status, created_at
            FROM profile_update_requests
            WHERE employee_id = %s AND id = %s
        """,
        "leave": """
            SELECT id, leave_type_label, start_date, end_date, duration_type, half_day_session,
                   description, status, review_comment, created_at
            FROM leaves_data
            WHERE employee_id = %s AND id = %s
        """,
        "wfh": """
            SELECT id, start_date, end_date, login_time, logout_time, description, status, review_comment, created_at
            FROM wfh_requests
            WHERE employee_id = %s AND id = %s
        """,
        "correction": """
            SELECT id, work_date, requested_punch_in, requested_punch_out, reason, status, review_comment, created_at
            FROM attendance_corrections
            WHERE employee_id = %s AND id = %s
        """,
        "document": """
            SELECT id, reference_code, document_name, description, status, hr_comment, created_at
            FROM documents
            WHERE employee_id = %s AND id = %s AND source = 'upload'
        """,
    }
    if request_type in REVIEW_TYPES:
        ensure_profile_edits_table()
        found = []
        with db_cursor() as cursor:
            if request_type not in HR_TYPES:
                found = manager_notifications(cursor, employee_id, request_type, request_id)
            elif session_is_hr():
                found = hr_notifications(cursor, employee_id, request_type, request_id)
        if not found:
            return jsonify({"error": "Request not found."}), 404
        review = dict(found[0])
        review.pop("notificationId")
        return jsonify(review)

    if request_type in ("attendancequery", "attendanceedit", "policy"):
        with db_cursor() as cursor:
            notes = attendance_notifications(cursor, employee_id) + policy_notifications(cursor, employee_id)
            found = [n for n in notes if n[0] == request_type and n[1] == request_id]
        if not found:
            return jsonify({"error": "Request not found."}), 404
        _, item_id, title, body, reference, created_at = found[0]
        return jsonify({
            "id": item_id, "requestType": request_type, "title": title, "body": body,
            "relatedRecord": reference, "status": title, "createdAt": created_at.isoformat(),
        })

    if request_type == "profileedit":
        ensure_profile_edits_table()
        with db_cursor() as cursor:
            cursor.execute(PROFILE_EDIT_QUERY + " AND e.id = %s", (employee_id, request_id))
            edit = cursor.fetchone()
        if not edit:
            return jsonify({"error": "Request not found."}), 404
        return jsonify({
            "id": edit["id"],
            "requestType": request_type,
            "title": PROFILE_EDIT_TITLE,
            "body": f"Your {edit['field_label']} request was edited and sent back for HR review.",
            "relatedRecord": edit["reference_code"],
            "status": edit["status"],
            "createdAt": edit["created_at"].isoformat(),
            "changes": profile_edit_changes(edit),
            "previous": {
                "title": edit["previous_title"],
                "body": edit["previous_body"],
                "createdAt": edit["previous_at"].isoformat(),
            },
        })

    if request_type == "hrchange":
        with db_cursor() as cursor:
            found = change_notifications(cursor, employee_id, request_id)
        if not found:
            return jsonify({"error": "Request not found."}), 404
        change = found[0]
        return jsonify({
            "id": change["id"],
            "requestType": request_type,
            "title": change["title"],
            "body": change["body"],
            "relatedRecord": change["reference"],
            "status": change["status"],
            "createdAt": change["createdAt"].isoformat(),
        })

    query = queries.get(request_type)
    if not query:
        return jsonify({"error": "Request not found."}), 404

    with db_cursor() as cursor:
        cursor.execute(query, (employee_id, request_id))
        row = cursor.fetchone()
    if not row:
        return jsonify({"error": "Request not found."}), 404

    if request_type == "profile":
        title = profile_notification_title(row)
        body = profile_notification_body(row)
        related_record = row["reference_code"]
    elif request_type == "leave":
        title = request_notification_title("Leave request", row["status"])
        body = leave_notification_body(row)
        related_record = f"LR-{row['id']}"
    elif request_type == "wfh":
        title = request_notification_title("Work from home request", row["status"])
        body = wfh_notification_body(row)
        related_record = f"WFH-{row['id']}"
    elif request_type == "document":
        title = document_notification_title(row)
        body = document_notification_body(row)
        related_record = row["reference_code"]
    else:
        title = request_notification_title("Attendance correction", row["status"])
        body = correction_notification_body(row)
        related_record = f"AC-{row['id']}"

    return jsonify(
        {
            "id": row["id"],
            "requestType": request_type,
            "title": title,
            "body": body,
            "relatedRecord": related_record,
            "status": row["status"],
            "createdAt": row["created_at"].isoformat(),
        }
    )

def nearest_floating_holiday(employee_id):
    today = date.today()
    with db_cursor() as cursor:
        cursor.execute(
            """
            SELECT holiday_date, name
            FROM floating_holidays
            WHERE holiday_date >= %s
            ORDER BY holiday_date
            """,
            (today,),
        )
        holidays = cursor.fetchall()
        cursor.execute(
            """
            SELECT start_date, end_date
            FROM leaves_data
            WHERE employee_id = %s
              AND leave_type_key = 'floating'
              AND status IN ('Pending', 'Approved')
            """,
            (employee_id,),
        )
        claimed = cursor.fetchall()
    for holiday in holidays:
        if any(row["start_date"] <= holiday["holiday_date"] <= row["end_date"] for row in claimed):
            continue
        return holiday
    return None


def prepare_leave_request(payload):
    leave_type_key = (payload.get("leaveTypeKey") or "").strip()
    start_date = (payload.get("startDate") or "").strip()
    end_date = (payload.get("endDate") or "").strip()
    duration_type = (payload.get("durationType") or "").strip()
    half_day_session = (payload.get("halfDaySession") or "").strip()
    description = (payload.get("description") or "").strip() or None

    leave_types = lookup("leave_types")
    if leave_type_key not in leave_types:
        return None, "Choose a valid leave type."
    if not start_date or not end_date:
        return None, "Enter the start date and end date."
    try:
        start = parse_iso_date(start_date)
        end = parse_iso_date(end_date)
    except ValueError:
        return None, "Enter valid leave dates."

    days = (end - start).days + 1
    if days < 1:
        return None, "End date must be on or after the start date."
    if days > 15:
        return None, "Maximum 15 days allowed."

    if leave_type_key == "floating":
        if start != end:
            return None, "Floating leave can be requested for one floating holiday."
        with db_cursor() as cursor:
            cursor.execute(
                "SELECT holiday_date, name FROM floating_holidays WHERE holiday_date = %s",
                (start,),
            )
            floating = cursor.fetchone()
        if not floating:
            return None, "Floating leave can be requested only for a floating holiday date."
        duration_type = "Full Day"
        day_count = 1
        half_day_session = None
    else:
        with db_cursor() as cursor:
            cursor.execute(
                """
                SELECT holiday_date, name
                FROM holidays
                WHERE holiday_date BETWEEN %s AND %s
                ORDER BY holiday_date
                """,
                (start, end),
            )
            holiday = cursor.fetchone()
        if holiday:
            return None, (
                f"{holiday['name']} is a fixed holiday. Leave cannot be claimed on {holiday['holiday_date'].isoformat()}."
            )
        if days > 1:
            duration_type = "Multiple Days"
            day_count = days
            half_day_session = None
        elif duration_type == "Half Day":
            day_count = 0.5
            if half_day_session not in ("Morning", "Afternoon"):
                return None, "Choose Morning or Afternoon."
        else:
            duration_type = "Full Day"
            day_count = 1
            half_day_session = None

    return {
        "leaveTypeKey": leave_type_key,
        "leaveTypeLabel": lookup("leave_types")[leave_type_key],
        "start": start,
        "end": end,
        "durationType": duration_type,
        "dayCount": day_count,
        "halfDaySession": half_day_session,
        "description": description,
    }, None


def claimed_floating_dates(employee_id):
    with db_cursor() as cursor:
        cursor.execute(
            """
            SELECT start_date
            FROM leaves_data
            WHERE employee_id = %s
              AND leave_type_key = 'floating'
              AND status IN ('Pending', 'Approved')
            """,
            (employee_id,),
        )
        return {row["start_date"] for row in cursor.fetchall()}


def insert_leave_requests(employee_id, prepared_rows):
    needed = {}
    future_keys = set()
    floating_dates = []
    claimed = claimed_floating_dates(employee_id)
    today = date.today()
    for row in prepared_rows:
        problem = future_year_leave_error(row["leaveTypeKey"], row["start"], today)
        if problem:
            return problem
        if row["leaveTypeKey"] in ("casual", "earned"):
            year = balance_year_for_leave(row["start"], today)
            key = (year, row["leaveTypeKey"])
            needed[key] = needed.get(key, 0.0) + float(row["dayCount"])
            if row["start"].year > today.year:
                future_keys.add(key)
        if row["leaveTypeKey"] == "floating":
            if row["start"] in claimed or row["start"] in floating_dates:
                return "This floating holiday has already been requested."
            floating_dates.append(row["start"])
    for (year, key), days in needed.items():
        balances = leave_balances(employee_id, year)
        if days > balances[key]["balance"]:
            if (year, key) in future_keys:
                return (
                    f"Not enough {balances[key]['label']} balance. "
                    "Leave in a later year uses this year's earned leave balance."
                )
            return f"Not enough {balances[key]['label']} balance for {year}."

    with db_cursor(commit=True) as cursor:
        # Nobody sits above the CEO, so the CEO's own leave is approved at once.
        own = is_ceo(cursor, employee_id)
        status = "Approved" if own else "Pending"
        for row in prepared_rows:
            cursor.execute(
                """
                INSERT INTO leaves_data (
                  employee_id, leave_type_key, leave_type_label, start_date, end_date,
                  duration_type, day_count, half_day_session, description, status,
                  reviewed_by, reviewed_at, review_comment
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, IF(%s, NOW(), NULL), %s)
                """,
                (
                    employee_id,
                    row["leaveTypeKey"],
                    row["leaveTypeLabel"],
                    row["start"],
                    row["end"],
                    row["durationType"],
                    row["dayCount"],
                    row["halfDaySession"],
                    row["description"],
                    status,
                    employee_id if own else None,
                    own,
                    "Self-approved" if own else None,
                ),
            )
    return None


@app.get("/api/leave-balances")
@require_auth
def get_leave_balances():
    return jsonify({"balances": leave_balances(g.session["employee_id"])})


@app.get("/api/floating-leave/nearest")
@require_auth
def get_nearest_floating_leave():
    holiday = nearest_floating_holiday(g.session["employee_id"])
    if not holiday:
        return jsonify({"holiday": None})
    return jsonify({
        "holiday": {
            "date": holiday["holiday_date"].isoformat(),
            "name": holiday["name"],
        }
    })


@app.get("/api/leave-types")
@require_auth
def list_leave_types():
    return jsonify({"leaveTypes": [{"key": key, "label": label} for key, label in lookup("leave_types").items()]})


@app.get("/api/floating-holidays")
@require_auth
def list_floating_holidays():
    claimed = claimed_floating_dates(g.session["employee_id"])
    with db_cursor() as cursor:
        cursor.execute(
            """
            SELECT holiday_date, name
            FROM floating_holidays
            ORDER BY holiday_date
            """
        )
        rows = cursor.fetchall()
    return jsonify({
        "holidays": [
            {
                "date": row["holiday_date"].isoformat(),
                "name": row["name"],
                "claimed": row["holiday_date"] in claimed,
            }
            for row in rows
        ]
    })


@app.post("/api/leaves-data")
@require_auth
def create_leave_request():
    payload = request.get_json(silent=True)
    if payload and isinstance(payload.get("requests"), list):
        raw_requests = payload["requests"]
    else:
        raw_requests = [{
            "leaveTypeKey": request.form.get("leaveTypeKey"),
            "startDate": request.form.get("startDate"),
            "endDate": request.form.get("endDate"),
            "durationType": request.form.get("durationType"),
            "halfDaySession": request.form.get("halfDaySession"),
            "description": request.form.get("description"),
        }]

    if not raw_requests:
        return jsonify({"error": "Add at least one leave request."}), 400

    prepared_rows = []
    for item in raw_requests:
        prepared, error = prepare_leave_request(item or {})
        if error:
            return jsonify({"error": error}), 400
        prepared_rows.append(prepared)

    error = insert_leave_requests(g.session["employee_id"], prepared_rows)
    if error:
        return jsonify({"error": error}), 400
    count = len(prepared_rows)
    with db_cursor() as cursor:
        own = is_ceo(cursor, g.session["employee_id"])
    if own:
        message = "Your leave was approved." if count == 1 else f"{count} leave requests were approved."
    else:
        message = (
            "The leave request was sent to your manager."
            if count == 1
            else f"{count} leave requests were sent to your manager."
        )
    return jsonify({
        "ok": True,
        "status": "Approved" if own else "Pending",
        "message": message,
        "balances": leave_balances(g.session["employee_id"]),
    }), 201


@app.get("/api/leaves-data")
@require_auth

def list_leaves_requests():
    with db_cursor() as cursor:
        cursor.execute(
            '''
            SELECT id, employee_id, leave_type_key, leave_type_label, start_date, end_date, duration_type, day_count, half_day_session, description, status, review_comment, created_at FROM leaves_data
            WHERE employee_id = %s
            ORDER BY created_at DESC
            ''',
            (g.session['employee_id'],),
        )
        rows=cursor.fetchall()
        return jsonify({
            "leaves": [
                {
                    "id": row["id"],
                    "employeeId": row["employee_id"],
                    "leaveTypeKey": row["leave_type_key"],
                    "leaveTypeLabel": row["leave_type_label"],
                    "startDate": row["start_date"].isoformat(),
                    "endDate": row["end_date"].isoformat(),
                    "durationType": row["duration_type"],
                    "dayCount": float(row["day_count"]),
                    "halfDaySession": row["half_day_session"],
                    "description": row["description"],
                    "status": row["status"],
                    "reviewComment": row["review_comment"],
                    "createdAt": row["created_at"].isoformat(),
                }
                for row in rows
            ]
        })

def parse_iso_date(value):
    return datetime.strptime(value, "%Y-%m-%d").date()


@app.get("/api/holidays")
@require_auth
def list_holidays():
    with db_cursor() as cursor:
        cursor.execute("SELECT holiday_date, name FROM holidays ORDER BY holiday_date")
        rows = cursor.fetchall()
    return jsonify({
        "holidays": [
            {"date": row["holiday_date"].isoformat(), "name": row["name"]}
            for row in rows
        ]
    })


@app.get("/api/attendance")
@require_auth
def list_calendar_data():
    try:
        year = int(request.args.get("year"))
        month = int(request.args.get("month"))
        start, end = month_bounds(year, month)
    except (TypeError, ValueError):
        return jsonify({"error": "Enter a valid year and month."}), 400

    today = date.today()
    punches, holidays, leaves, wfh_rows = load_month_context(g.session["employee_id"], start, end)
    days = []
    current = start
    while current <= end:
        days.append(
            build_day_payload(
                current,
                today,
                punches.get(current),
                holidays.get(current),
                find_leave_for_day(leaves, current),
                find_wfh_for_day(wfh_rows, current),
            )
        )
        current += timedelta(days=1)

    return jsonify({"year": year, "month": month, "today": today.isoformat(), "days": days})


@app.get("/api/attendance/day")
@require_auth
def attendance_day():
    raw = (request.args.get("date") or "").strip()
    try:
        day = parse_iso_date(raw)
    except ValueError:
        return jsonify({"error": "Enter a valid date."}), 400

    punches, holidays, leaves, wfh_rows = load_month_context(g.session["employee_id"], day, day)
    return jsonify(
        build_day_payload(
            day,
            date.today(),
            punches.get(day),
            holidays.get(day),
            find_leave_for_day(leaves, day),
            find_wfh_for_day(wfh_rows, day),
        )
    )


@app.post("/api/attendance/punches")
@require_auth
def save_punches():
    payload = request.get_json(silent=True) or {}
    raw_date = (payload.get("date") or "").strip()
    punch_in = (payload.get("punchIn") or "").strip()
    punch_out = (payload.get("punchOut") or "").strip()
    try:
        day = parse_iso_date(raw_date)
    except ValueError:
        return jsonify({"error": "Enter a valid date."}), 400
    if not can_edit_punches(day, date.today()):
        return jsonify({"error": "Punches can be saved only for this week and last week."}), 400
    if approved_full_day_leave(g.session["employee_id"], day):
        return jsonify({"error": "This day is an approved full-day leave, so punches cannot be saved."}), 400
    if not punch_in and not punch_out:
        return jsonify({"error": "Enter punch in, punch out, or both."}), 400

    try:
        punch_in_dt = datetime.combine(day, parse_clock(punch_in)) if punch_in else None
        punch_out_dt = datetime.combine(day, parse_clock(punch_out)) if punch_out else None
    except ValueError:
        return jsonify({"error": "Enter valid punch times."}), 400
    if punch_in_dt and punch_out_dt and punch_out_dt < punch_in_dt:
        return jsonify({"error": "Punch out must be after punch in."}), 400

    with db_cursor(commit=True) as cursor:
        cursor.execute(
            """
            INSERT INTO attendance_days (employee_id, work_date, punch_in, punch_out)
            VALUES (%s, %s, %s, %s)
            ON DUPLICATE KEY UPDATE punch_in = VALUES(punch_in), punch_out = VALUES(punch_out)
            """,
            (g.session["employee_id"], day, punch_in_dt, punch_out_dt),
        )

    punches, holidays, leaves, wfh_rows = load_month_context(g.session["employee_id"], day, day)
    return jsonify(
        build_day_payload(
            day,
            date.today(),
            punches.get(day),
            holidays.get(day),
            find_leave_for_day(leaves, day),
            find_wfh_for_day(wfh_rows, day),
        )
    )


@app.post("/api/attendance/punch-in")
@require_auth
def punch_in():
    today = date.today()
    now = datetime.now()
    employee_id = g.session["employee_id"]
    punches, holidays, leaves, wfh_rows = load_month_context(employee_id, today, today)
    payload = build_day_payload(
        today,
        today,
        punches.get(today),
        holidays.get(today),
        find_leave_for_day(leaves, today),
        find_wfh_for_day(wfh_rows, today),
    )
    if approved_full_day_leave(employee_id, today):
        return jsonify({"error": "Today is an approved full-day leave, so punch in is not available."}), 400
    if not payload["canPunchIn"]:
        return jsonify({"error": "Punch in is not available for today."}), 400

    with db_cursor(commit=True) as cursor:
        cursor.execute(
            """
            INSERT INTO attendance_days (employee_id, work_date, punch_in)
            VALUES (%s, %s, %s)
            ON DUPLICATE KEY UPDATE punch_in = VALUES(punch_in)
            """,
            (employee_id, today, now),
        )
    return jsonify({"ok": True, "date": today.isoformat(), "punchIn": now.strftime("%H:%M")})


@app.post("/api/attendance/punch-out")
@require_auth
def punch_out():
    today = date.today()
    now = datetime.now()
    employee_id = g.session["employee_id"]
    punches, holidays, leaves, wfh_rows = load_month_context(employee_id, today, today)
    payload = build_day_payload(
        today,
        today,
        punches.get(today),
        holidays.get(today),
        find_leave_for_day(leaves, today),
        find_wfh_for_day(wfh_rows, today),
    )
    if approved_full_day_leave(employee_id, today):
        return jsonify({"error": "Today is an approved full-day leave, so punch out is not available."}), 400
    if not payload["canPunchOut"]:
        return jsonify({"error": "Punch out is available only after punch in."}), 400

    with db_cursor(commit=True) as cursor:
        cursor.execute(
            """
            UPDATE attendance_days
            SET punch_out = %s
            WHERE employee_id = %s AND work_date = %s
            """,
            (now, employee_id, today),
        )
    return jsonify({"ok": True, "date": today.isoformat(), "punchOut": now.strftime("%H:%M")})


def parse_clock(value):
    return datetime.strptime(value[:5], "%H:%M").time()


@app.post("/api/wfh-requests")
@require_auth
def create_wfh_request():
    start_date = (request.form.get("startDate") or "").strip()
    end_date = (request.form.get("endDate") or "").strip()
    login_time = (request.form.get("loginTime") or "").strip()
    logout_time = (request.form.get("logoutTime") or "").strip()
    break_minutes = (request.form.get("breakMinutes") or "60").strip()
    description = (request.form.get("description") or "").strip() or None

    try:
        start = parse_iso_date(start_date)
        end = parse_iso_date(end_date)
        login = parse_clock(login_time)
        logout = parse_clock(logout_time)
        break_value = int(break_minutes)
    except ValueError:
        return jsonify({"error": "Enter valid dates and times."}), 400

    if end < start:
        return jsonify({"error": "End date must be on or after the start date."}), 400
    if break_value < 0:
        return jsonify({"error": "Break duration cannot be negative."}), 400

    employee_id = g.session["employee_id"]
    with db_cursor(commit=True) as cursor:
        own = is_ceo(cursor, employee_id)
        cursor.execute(
            """
            INSERT INTO wfh_requests (
              employee_id, start_date, end_date, login_time, logout_time, break_minutes, description, status,
              reviewed_by, reviewed_at, review_comment
            ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, IF(%s, NOW(), NULL), %s)
            """,
            (
                employee_id, start, end, login, logout, break_value, description,
                "Approved" if own else "Pending",
                employee_id if own else None,
                own,
                "Self-approved" if own else None,
            ),
        )
    message = "Your work from home request was approved." if own else "The work from home request was sent to your manager."
    return jsonify({"ok": True, "status": "Approved" if own else "Pending", "message": message}), 201


@app.get("/api/wfh-requests")
@require_auth
def list_wfh_requests():
    with db_cursor() as cursor:
        cursor.execute(
            """
            SELECT id, start_date, end_date, login_time, logout_time, break_minutes, description, status, created_at
            FROM wfh_requests
            WHERE employee_id = %s
            ORDER BY created_at DESC
            """,
            (g.session["employee_id"],),
        )
        rows = cursor.fetchall()
    return jsonify({
        "requests": [
            {
                "id": row["id"],
                "startDate": row["start_date"].isoformat(),
                "endDate": row["end_date"].isoformat(),
                "loginTime": format_clock(row["login_time"]),
                "logoutTime": format_clock(row["logout_time"]),
                "breakMinutes": row["break_minutes"],
                "description": row["description"],
                "status": row["status"],
                "createdAt": row["created_at"].isoformat(),
            }
            for row in rows
        ]
    })


@app.post("/api/attendance-corrections")
@require_auth
def create_attendance_correction():
    work_date = (request.form.get("workDate") or "").strip()
    requested_in = (request.form.get("requestedPunchIn") or "").strip()
    requested_out = (request.form.get("requestedPunchOut") or "").strip()
    reason = (request.form.get("reason") or "").strip() or None

    try:
        day = parse_iso_date(work_date)
    except ValueError:
        return jsonify({"error": "Enter a valid date."}), 400
    if not requested_in and not requested_out:
        return jsonify({"error": "Enter a requested punch in or punch out."}), 400

    try:
        requested_in_dt = datetime.combine(day, parse_clock(requested_in)) if requested_in else None
        requested_out_dt = datetime.combine(day, parse_clock(requested_out)) if requested_out else None
    except ValueError:
        return jsonify({"error": "Enter valid punch times."}), 400

    with db_cursor() as cursor:
        cursor.execute(
            """
            SELECT punch_in, punch_out
            FROM attendance_days
            WHERE employee_id = %s AND work_date = %s
            """,
            (g.session["employee_id"], day),
        )
        current = cursor.fetchone()

    with db_cursor(commit=True) as cursor:
        cursor.execute(
            """
            INSERT INTO attendance_corrections (
              employee_id, work_date, original_punch_in, original_punch_out,
              requested_punch_in, requested_punch_out, reason, status
            ) VALUES (%s, %s, %s, %s, %s, %s, %s, 'Pending')
            """,
            (
                g.session["employee_id"],
                day,
                current["punch_in"] if current else None,
                current["punch_out"] if current else None,
                requested_in_dt,
                requested_out_dt,
                reason,
            ),
        )
    return jsonify({"ok": True, "status": "Pending", "message": "The attendance correction was submitted."}), 201


@app.get("/api/attendance-corrections")
@require_auth
def list_attendance_corrections():
    with db_cursor() as cursor:
        cursor.execute(
            """
            SELECT id, work_date, original_punch_in, original_punch_out,
                   requested_punch_in, requested_punch_out, reason, status, created_at
            FROM attendance_corrections
            WHERE employee_id = %s
            ORDER BY created_at DESC
            """,
            (g.session["employee_id"],),
        )
        rows = cursor.fetchall()
    return jsonify({
        "requests": [
            {
                "id": row["id"],
                "workDate": row["work_date"].isoformat(),
                "originalPunchIn": format_clock(row["original_punch_in"]),
                "originalPunchOut": format_clock(row["original_punch_out"]),
                "requestedPunchIn": format_clock(row["requested_punch_in"]),
                "requestedPunchOut": format_clock(row["requested_punch_out"]),
                "reason": row["reason"],
                "status": row["status"],
                "createdAt": row["created_at"].isoformat(),
            }
            for row in rows
        ]
    })


def document_payload(row, versions=None):
    payload = {
        "id": row["id"],
        "referenceCode": row["reference_code"],
        "source": row["source"],
        "categoryKey": row["category_key"],
        "categoryLabel": row["category_label"],
        "documentName": row["document_name"],
        "description": row["description"],
        "status": row["status"],
        "currentVersion": row["current_version"],
        "hrComment": row["hr_comment"],
        "createdAt": row["created_at"].isoformat(),
        "updatedAt": row["updated_at"].isoformat() if row.get("updated_at") else row["created_at"].isoformat(),
        "actionLabel": document_action_label(row["status"]),
    }
    if versions is not None:
        payload["versions"] = [
            {
                "versionNumber": item["version_number"],
                "originalFilename": item["original_filename"],
                "fileSize": item["file_size"],
                "description": item["description"],
                "createdAt": item["created_at"].isoformat(),
            }
            for item in versions
        ]
    return payload


def document_action_label(status):
    if status in ("Rejected", "Resubmission requested"):
        return "Resubmit"
    if status == "Pending verification":
        return "View status"
    return "View / Download"


def fetch_employee_document(employee_id, document_id):
    with db_cursor() as cursor:
        cursor.execute(
            """
            SELECT id, employee_id, reference_code, source, category_key, category_label,
                   document_name, description, status, current_version, hr_comment,
                   created_at, updated_at
            FROM documents
            WHERE employee_id = %s AND id = %s
            """,
            (employee_id, document_id),
        )
        return cursor.fetchone()


def save_document_file(upload):
    original_name, data, error = read_pdf(upload)
    if error:
        return None, None, None, error
    return original_name, store_pdf(original_name, data), len(data), None


@app.get("/api/document-categories")
@require_auth
def list_document_categories():
    return jsonify({
        "categories": [
            {"key": key, "label": label}
            for key, label in lookup("document_categories").items()
        ]
    })


@app.get("/api/documents")
@require_auth
def list_documents():
    with db_cursor() as cursor:
        cursor.execute(
            """
            SELECT id, employee_id, reference_code, source, category_key, category_label,
                   document_name, description, status, current_version, hr_comment,
                   created_at, updated_at
            FROM documents
            WHERE employee_id = %s
            ORDER BY created_at DESC, id DESC
            """,
            (g.session["employee_id"],),
        )
        rows = cursor.fetchall()
    return jsonify({"documents": [document_payload(row) for row in rows]})


@app.get("/api/documents/<int:document_id>")
@require_auth
def get_document(document_id):
    row = fetch_employee_document(g.session["employee_id"], document_id)
    if not row:
        return jsonify({"error": "Document not found."}), 404
    with db_cursor() as cursor:
        cursor.execute(
            """
            SELECT version_number, original_filename, file_size, description, created_at
            FROM document_versions
            WHERE document_id = %s
            ORDER BY version_number DESC
            """,
            (document_id,),
        )
        versions = cursor.fetchall()
    return jsonify(document_payload(row, versions))


@app.get("/api/documents/<int:document_id>/file")
@require_auth
def download_document(document_id):
    row = fetch_employee_document(g.session["employee_id"], document_id)
    if not row:
        return jsonify({"error": "Document not found."}), 404
    with db_cursor() as cursor:
        cursor.execute(
            """
            SELECT original_filename, stored_filename
            FROM document_versions
            WHERE document_id = %s AND version_number = %s
            """,
            (document_id, row["current_version"]),
        )
        version = cursor.fetchone()
    if not version:
        return jsonify({"error": "Document file not found."}), 404
    path = UPLOAD_FOLDER / version["stored_filename"]
    if not path.exists():
        return jsonify({"error": "Document file not found."}), 404
    return send_file(path, mimetype="application/pdf", download_name=version["original_filename"], as_attachment=False)


@app.post("/api/documents")
@require_auth
def create_document_request():
    employee_id = g.session["employee_id"]
    category_key = (request.form.get("categoryKey") or "").strip()
    document_name = (request.form.get("documentName") or "").strip()
    description = (request.form.get("description") or "").strip()
    resubmit_id = (request.form.get("resubmitDocumentId") or "").strip()
    upload = request.files.get("file")

    categories = lookup("document_categories")
    if category_key not in categories:
        return jsonify({"error": "Choose a valid document category."}), 400
    if not document_name:
        return jsonify({"error": "Enter a document name."}), 400
    if not description:
        return jsonify({"error": "Enter a description or reason."}), 400

    original_name, stored_name, file_size, error = save_document_file(upload)
    if error:
        return jsonify({"error": error}), 400

    with db_cursor(commit=True) as cursor:
        if resubmit_id:
            try:
                document_id = int(resubmit_id)
            except ValueError:
                return jsonify({"error": "Choose a valid document to resubmit."}), 400
            cursor.execute(
                """
                SELECT id, status, current_version
                FROM documents
                WHERE employee_id = %s AND id = %s
                """,
                (employee_id, document_id),
            )
            existing = cursor.fetchone()
            if not existing:
                return jsonify({"error": "Document not found."}), 404
            if existing["status"] not in ("Rejected", "Resubmission requested"):
                return jsonify({"error": "This document is not waiting for a new version."}), 400
            next_version = existing["current_version"] + 1
            cursor.execute(
                """
                UPDATE documents
                SET category_key=%s, category_label=%s, document_name=%s, description=%s,
                    status='Pending verification', current_version=%s, hr_comment=NULL
                WHERE id=%s
                """,
                (
                    category_key,
                    categories[category_key],
                    document_name,
                    description,
                    next_version,
                    document_id,
                ),
            )
            cursor.execute(
                """
                INSERT INTO document_versions (
                  document_id, version_number, original_filename, stored_filename, file_size, description
                ) VALUES (%s, %s, %s, %s, %s, %s)
                """,
                (document_id, next_version, original_name, stored_name, file_size, description),
            )
        else:
            cursor.execute(
                """
                SELECT id
                FROM documents
                WHERE employee_id = %s
                  AND document_name = %s
                  AND category_key = %s
                  AND status = 'Pending verification'
                """,
                (employee_id, document_name, category_key),
            )
            if cursor.fetchone():
                return jsonify({"error": "A pending request already exists for this document."}), 400
            cursor.execute(
                """
                INSERT INTO documents (
                  employee_id, source, category_key, category_label, document_name,
                  description, status, current_version
                ) VALUES (%s, 'upload', %s, %s, %s, %s, 'Pending verification', 1)
                """,
                (
                    employee_id,
                    category_key,
                    categories[category_key],
                    document_name,
                    description,
                ),
            )
            document_id = cursor.lastrowid
            cursor.execute(
                "UPDATE documents SET reference_code=%s WHERE id=%s",
                (f"DOC-{document_id:04d}", document_id),
            )
            cursor.execute(
                """
                INSERT INTO document_versions (
                  document_id, version_number, original_filename, stored_filename, file_size, description
                ) VALUES (%s, 1, %s, %s, %s, %s)
                """,
                (document_id, original_name, stored_name, file_size, description),
            )

        cursor.execute(
            """
            SELECT id, employee_id, reference_code, source, category_key, category_label,
                   document_name, description, status, current_version, hr_comment,
                   created_at, updated_at
            FROM documents
            WHERE id = %s
            """,
            (document_id,),
        )
        row = cursor.fetchone()

    return jsonify({
        "ok": True,
        "message": "Document request sent to HR",
        "document": document_payload(row),
        "nextStep": "HR reviews and approves, rejects or requests resubmission.",
    }), 201


@app.get("/api/handbook")
@require_auth
def get_handbook():
    with db_cursor() as cursor:
        policy = current_handbook(cursor, g.session["employee_id"])
        if not policy:
            return jsonify({"error": "The employee handbook is not published."}), 404
        chapters = []
        # The typed chapter summaries belong to the original edition only.
        if not policy["published_by"]:
            cursor.execute("SELECT id, title, body FROM handbook_chapters WHERE handbook_id = 1 ORDER BY sort_order")
            chapters = cursor.fetchall()
    effective = policy["effective_date"]
    return jsonify({
        "handbook": {
            "title": policy["title"],
            "versionLabel": f"Version {policy['version']}",
            "effectiveDate": effective.isoformat(),
            "effectiveDateLabel": effective.strftime("%d %b %Y").lstrip("0"),
            "chapters": chapters,
        }
    })


@app.get("/api/handbook/file")
@require_auth
def download_handbook():
    with db_cursor() as cursor:
        policy = current_handbook(cursor, g.session["employee_id"])
    if not policy:
        return jsonify({"error": "The employee handbook is not published."}), 404
    return send_pdf(policy["stored_filename"], "Everlume_Employee_Policy_Handbook.pdf")


if __name__ == "__main__":
    app.run(
        host=os.getenv("FLASK_HOST", "127.0.0.1"),
        port=int(os.getenv("FLASK_PORT", "5000")),
        debug=True,
    )


