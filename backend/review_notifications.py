"""Notifications for the manager or HR user who has to review someone else's request."""
from approvals import KINDS, request_item

MANAGER_TYPES = {"reviewleave": "leave", "reviewwfh": "wfh"}
HR_TYPES = ("reviewprofile", "reviewdocument", "reviewcorrection", "reviewquery")
REVIEW_TYPES = (*MANAGER_TYPES, *HR_TYPES)

TIMED = {
    "leave": ("reviewleave", "Leave request", "/leave"),
    "wfh": ("reviewwfh", "Work from home request", "/approvals"),
    "correction": ("reviewcorrection", "Attendance correction", "/hr/attendance/corrections"),
}


def details(pairs):
    return [{"label": label, "value": str(value)} for label, value in pairs if value not in (None, "")]


def review_link(path, row, pending="Pending", **extra):
    params = {"request": row["id"], **extra}
    if row["status"] != pending:
        params["status"] = row["status"]
    return {"path": path, "queryParams": params}


def note(request_type, row, title, body, reference, created_at, fields, link, version=None):
    notification_id = f"{request_type}-{row['id']}"
    if version:
        notification_id += f"-{version}"
    return {
        "notificationId": notification_id,
        "id": row["id"],
        "requestType": request_type,
        "title": title,
        "body": body,
        "relatedRecord": reference,
        "status": row["status"],
        "createdAt": created_at.isoformat(),
        "details": [{"label": "Employee", "value": f"{row['full_name']} ({row['employee_code']})"}, *fields],
        "reviewLink": link,
    }


def timed_notes(cursor, kind, where, params):
    request_type, name, path = TIMED[kind]
    cursor.execute(
        f"""
        SELECT r.*, e.full_name, e.employee_code
        FROM {KINDS[kind]} r JOIN employees e ON e.id = r.employee_id
        WHERE {where}
        """,
        params,
    )
    notes = []
    for row in cursor.fetchall():
        item = request_item(kind, row)
        fields = list(item["details"])
        if row.get("review_comment"):
            fields.append({"label": "Decision comment", "value": row["review_comment"]})
        extra = {"tab": "approve"} if kind == "leave" else {} if kind == "correction" else {"kind": kind}
        notes.append(note(
            request_type, row,
            f"{name} from {row['full_name']}",
            f"{row['full_name']} submitted a {name.lower()} for {item['dates']}.",
            item["reference"], row["created_at"], fields, review_link(path, row, **extra),
        ))
    return notes


def manager_notifications(cursor, manager_id, request_type=None, request_id=None):
    where = "(e.manager_id = %s OR e.manager_id_2 = %s) AND r.employee_id <> %s"
    params = [manager_id, manager_id, manager_id]
    if request_id is None:
        where += " AND r.status = 'Pending'"
        kinds = MANAGER_TYPES.values()
    else:
        where += " AND r.id = %s"
        params.append(request_id)
        kinds = [MANAGER_TYPES[request_type]]
    return [item for kind in kinds for item in timed_notes(cursor, kind, where, params)]


def profile_notes(cursor, where, params):
    cursor.execute(
        f"""
        SELECT r.*, e.full_name, e.employee_code,
               (SELECT MAX(x.id) FROM profile_update_edits x WHERE x.request_id = r.id) AS edit_id
        FROM profile_update_requests r JOIN employees e ON e.id = r.employee_id
        WHERE {where}
        """,
        params,
    )
    notes = []
    for row in cursor.fetchall():
        edited = bool(row["edit_id"])
        fields = details([
            ("Field", row["field_label"]),
            ("Current value", row["current_value"] or "—"),
            ("Proposed value", row["requested_value"]),
            ("Reason", row["reason"]),
            ("Supporting document", "Attached" if row["supporting_document"] else None),
            ("Decision comment", row["hr_comment"]),
        ])
        notes.append(note(
            "reviewprofile", row,
            f"Profile update {'edited' if edited else 'request'} from {row['full_name']}",
            f"{row['full_name']} asked to change {row['field_label']}.",
            row["reference_code"], row["updated_at"] or row["created_at"], fields,
            {"path": "/hr/profile-requests", "queryParams": {"request": row["id"]}},
            row["edit_id"],
        ))
    return notes


def document_notes(cursor, where, params):
    cursor.execute(
        f"""
        SELECT r.*, e.full_name, e.employee_code, v.created_at AS uploaded_at
        FROM documents r JOIN employees e ON e.id = r.employee_id
        LEFT JOIN document_versions v ON v.document_id = r.id AND v.version_number = r.current_version
        WHERE r.source = 'upload' AND {where}
        """,
        params,
    )
    notes = []
    for row in cursor.fetchall():
        version = row["current_version"] or 1
        fields = details([
            ("Document", row["document_name"]),
            ("Category", row["category_label"]),
            ("Version", version),
            ("Description", row["description"]),
            ("Decision comment", row["hr_comment"]),
        ])
        notes.append(note(
            "reviewdocument", row,
            f"Document {'resubmitted' if version > 1 else 'uploaded'} by {row['full_name']}",
            f"{row['full_name']} sent {row['document_name']} for verification.",
            row["reference_code"], row["uploaded_at"] or row["created_at"], fields,
            review_link("/hr/documents", row, "Pending verification"),
            version,
        ))
    return notes


def query_notes(cursor, where, params, pending_only):
    cursor.execute(
        f"""
        SELECT r.*, e.full_name, e.employee_code, m.id AS message_id, m.body AS message, m.created_at AS replied_at
        FROM attendance_queries r
        JOIN employees e ON e.id = r.employee_id
        JOIN attendance_query_messages m ON m.id = (
          SELECT MAX(x.id) FROM attendance_query_messages x
          WHERE x.query_id = r.id AND x.sender_id = r.employee_id
        )
        WHERE {where}
        """ + (
            " AND r.status = 'Open' AND m.id = (SELECT MAX(y.id) FROM attendance_query_messages y WHERE y.query_id = r.id)"
            if pending_only else ""
        ),
        params,
    )
    return [
        note(
            "reviewquery", row,
            f"Attendance query reply from {row['full_name']}",
            f"{row['full_name']} replied to an attendance query.",
            f"AQ-{row['id']:04d}", row["replied_at"],
            details([("Week of", row["week_start"].isoformat()), ("Reply", row["message"])]),
            {"path": "/hr/attendance/shortfall", "queryParams": {"request": row["id"]}},
            row["message_id"],
        )
        for row in cursor.fetchall()
    ]


def hr_notifications(cursor, reviewer_id, request_type=None, request_id=None):
    pending_only = request_id is None
    where, params = "r.employee_id <> %s", [reviewer_id]
    if not pending_only:
        where += " AND r.id = %s"
        params.append(request_id)

    def pending(status):
        return where + (f" AND r.status = '{status}'" if pending_only else "")

    builders = {
        "reviewprofile": lambda: profile_notes(cursor, pending("Pending"), params),
        "reviewdocument": lambda: document_notes(cursor, pending("Pending verification"), params),
        "reviewcorrection": lambda: timed_notes(cursor, "correction", pending("Pending"), params),
        "reviewquery": lambda: query_notes(cursor, where, params, pending_only),
    }
    chosen = builders if pending_only else [request_type]
    return [item for key in chosen for item in builders[key]()]
