"""HR document verification queue and versioned company policies."""
from datetime import date

from flask import Blueprint, g, jsonify, request, send_file

from auth import require_auth, require_hr
from db import db_cursor
from uploads_util import UPLOAD_FOLDER, read_pdf, store_pdf

documents_hr = Blueprint("documents_hr", __name__, url_prefix="/api")

STATUSES = ("Pending verification", "Verified", "Rejected", "Resubmission requested")


def send_pdf(stored_filename, download_name):
    path = UPLOAD_FOLDER / (stored_filename or "")
    if not stored_filename or not path.exists():
        return jsonify({"error": "File not found."}), 404
    return send_file(path, mimetype="application/pdf", download_name=download_name, as_attachment=False)


def document_row(row):
    return {
        "id": row["id"],
        "referenceCode": row["reference_code"],
        "employeeName": row["full_name"],
        "employeeCode": row["employee_code"],
        "documentName": row["document_name"],
        "category": row["category_label"],
        "description": row["description"],
        "status": row["status"],
        "currentVersion": row["current_version"],
        "hrComment": row["hr_comment"],
        "canDecide": row["status"] == "Pending verification" and row["employee_id"] != g.session["employee_id"],
        "isSelf": row["employee_id"] == g.session["employee_id"],
    }


def select_documents(cursor, where, params):
    cursor.execute(
        f"""
        SELECT d.*, e.full_name, e.employee_code
        FROM documents d JOIN employees e ON e.id = d.employee_id
        WHERE d.source = 'upload' AND {where}
        ORDER BY d.updated_at DESC, d.id DESC
        """,
        params,
    )
    return cursor.fetchall()


@documents_hr.get("/hr/documents")
@require_hr
def queue():
    where, params = ["1 = 1"], []
    status = request.args.get("status")
    if status in STATUSES:
        where.append("d.status = %s")
        params.append(status)
    department = request.args.get("departmentId", type=int)
    if department:
        where.append("e.department_id = %s")
        params.append(department)
    with db_cursor() as cursor:
        rows = select_documents(cursor, " AND ".join(where), params)
        cursor.execute("SELECT COUNT(*) AS total FROM documents WHERE source = 'upload' AND status = 'Pending verification'")
        pending = cursor.fetchone()["total"]
    return jsonify({"documents": [document_row(row) for row in rows], "pending": pending})


@documents_hr.get("/hr/documents/<int:document_id>")
@require_hr
def detail(document_id):
    with db_cursor() as cursor:
        rows = select_documents(cursor, "d.id = %s", (document_id,))
        if not rows:
            return jsonify({"error": "Document not found."}), 404
        cursor.execute("SELECT * FROM document_versions WHERE document_id = %s ORDER BY version_number DESC",
                       (document_id,))
        versions = cursor.fetchall()
        cursor.execute(
            """
            SELECT r.version_number, r.decision, r.comment, r.reviewed_at, e.full_name
            FROM document_reviews r JOIN employees e ON e.id = r.reviewed_by
            WHERE r.document_id = %s ORDER BY r.id
            """,
            (document_id,),
        )
        reviews = cursor.fetchall()
        # "Old" files: earlier versions of this request, and what the same employee
        # sent before under the same category (a new request instead of a new version).
        cursor.execute(
            """
            SELECT d.id, d.reference_code, d.document_name, d.status, v.version_number, v.created_at
            FROM documents d JOIN document_versions v ON v.document_id = d.id
            WHERE d.source = 'upload' AND d.employee_id = %s AND d.category_key = %s
              AND ((d.id = %s AND v.version_number < d.current_version) OR d.id < %s)
            ORDER BY v.created_at DESC, v.id DESC
            """,
            (rows[0]["employee_id"], rows[0]["category_key"], document_id, document_id),
        )
        earlier = cursor.fetchall()
    return jsonify({
        **document_row(rows[0]),
        "versions": [
            {"versionNumber": item["version_number"], "filename": item["original_filename"],
             "description": item["description"], "createdAt": item["created_at"].isoformat()}
            for item in versions
        ],
        "earlier": [
            {"documentId": item["id"], "referenceCode": item["reference_code"], "documentName": item["document_name"],
             "status": item["status"], "versionNumber": item["version_number"],
             "createdAt": item["created_at"].isoformat()}
            for item in earlier
        ],
        "reviews": [
            {"versionNumber": item["version_number"], "decision": item["decision"], "comment": item["comment"],
             "reviewer": item["full_name"], "reviewedAt": item["reviewed_at"].isoformat()}
            for item in reviews
        ],
    })


@documents_hr.get("/hr/documents/<int:document_id>/versions/<int:version>/file")
@require_hr
def version_file(document_id, version):
    with db_cursor() as cursor:
        cursor.execute(
            "SELECT original_filename, stored_filename FROM document_versions WHERE document_id = %s AND version_number = %s",
            (document_id, version),
        )
        row = cursor.fetchone()
    return send_pdf(row and row["stored_filename"], row and row["original_filename"])


# Policies: one row per published version. The same title means a new version.

def policy_list(cursor):
    """Every version with its status today, newest first within each title."""
    cursor.execute(
        """
        SELECT p.*, d.name AS department
        FROM policies p LEFT JOIN departments d ON d.id = p.audience_department_id
        ORDER BY p.title, p.version DESC
        """
    )
    rows = cursor.fetchall()
    current = {}
    for row in sorted(rows, key=lambda item: (item["effective_date"], item["version"])):
        if row["effective_date"] <= date.today():
            current[row["title"]] = row["id"]
    for row in rows:
        if row["effective_date"] > date.today():
            row["status"] = "Scheduled"
        else:
            row["status"] = "Published" if current[row["title"]] == row["id"] else "Superseded"
    return rows


def policy_payload(row):
    return {
        "id": row["id"],
        "title": row["title"],
        "audience": row["department"] or "All employees",
        "version": row["version"],
        "effectiveDate": row["effective_date"].isoformat(),
        "status": row["status"],
    }


def visible_policies(cursor, employee_id):
    """The version in force today of each policy meant for this employee."""
    cursor.execute("SELECT department_id FROM employees WHERE id = %s", (employee_id,))
    department = cursor.fetchone()["department_id"]
    return [
        row for row in policy_list(cursor)
        if row["status"] == "Published" and row["audience_department_id"] in (None, department)
    ]


@documents_hr.get("/hr/policies")
@require_hr
def all_policies():
    with db_cursor() as cursor:
        rows = policy_list(cursor)
        cursor.execute("SELECT id, name FROM departments ORDER BY id")
        departments = cursor.fetchall()
    return jsonify({"policies": [policy_payload(row) for row in rows], "departments": departments})


@documents_hr.post("/hr/policies")
@require_hr
def publish_policy():
    title = " ".join((request.form.get("title") or "").split())[:180]
    audience = request.form.get("audience") or None
    name, content, problem = read_pdf(request.files.get("file"))
    try:
        effective = date.fromisoformat(request.form.get("effectiveDate") or "")
    except ValueError:
        return jsonify({"error": "Choose an effective date."}), 400
    if not title:
        return jsonify({"error": "Enter a policy title."}), 400
    if problem:
        return jsonify({"error": problem}), 400
    with db_cursor(commit=True) as cursor:
        if audience:
            cursor.execute("SELECT 1 FROM departments WHERE id = %s", (audience,))
            if not cursor.fetchone():
                return jsonify({"error": "Choose a valid audience."}), 400
        cursor.execute("SELECT title, version, effective_date FROM policies WHERE title = %s ORDER BY version DESC FOR UPDATE",
                       (title,))
        previous = cursor.fetchone()
        if previous and effective < previous["effective_date"]:
            return jsonify({"error": f"Version {previous['version']} takes effect on {previous['effective_date']:%d %b %Y}. "
                                     "Choose that date or later."}), 400
        version = previous["version"] + 1 if previous else 1
        cursor.execute(
            """
            INSERT INTO policies (title, audience_department_id, version, effective_date, stored_filename,
              original_filename, published_by) VALUES (%s, %s, %s, %s, %s, %s, %s)
            """,
            (previous["title"] if previous else title, audience, version, effective, store_pdf(name, content), name,
             g.session["employee_id"]),
        )
    return jsonify({"version": version}), 201


@documents_hr.get("/hr/policies/<int:policy_id>/file")
@require_hr
def hr_policy_file(policy_id):
    with db_cursor() as cursor:
        cursor.execute("SELECT stored_filename, original_filename FROM policies WHERE id = %s", (policy_id,))
        row = cursor.fetchone()
    return send_pdf(row and row["stored_filename"], row and row["original_filename"])


@documents_hr.get("/policies")
@require_auth
def my_policies():
    with db_cursor() as cursor:
        rows = visible_policies(cursor, g.session["employee_id"])
    return jsonify({"policies": [policy_payload(row) for row in rows]})


@documents_hr.get("/policies/<int:policy_id>/file")
@require_auth
def my_policy_file(policy_id):
    with db_cursor() as cursor:
        row = next((item for item in visible_policies(cursor, g.session["employee_id"]) if item["id"] == policy_id), None)
    return send_pdf(row and row["stored_filename"], row and row["original_filename"])


def current_handbook(cursor, employee_id):
    cursor.execute("SELECT title FROM handbook WHERE id = 1")
    handbook = cursor.fetchone()
    if not handbook:
        return None
    return next((row for row in visible_policies(cursor, employee_id) if row["title"] == handbook["title"]), None)


def policy_notifications(cursor, employee_id):
    """(type, id, title, body, reference, when) for policies HR published to this employee."""
    notes = []
    for row in visible_policies(cursor, employee_id):
        if row["published_by"]:
            when = row["effective_date"].strftime("%d %b %Y").lstrip("0")
            notes.append(("policy", row["id"], "Company policy published",
                          f"{row['title']}, version {row['version']}, effective {when}.",
                          f"POL-{row['id']:04d}", row["created_at"]))
    return notes
