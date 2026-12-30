"""HR: create employees, search them and edit their records directly."""
import json
import re
import secrets
from calendar import monthrange
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation

import bcrypt
import pymysql
from flask import Blueprint, g, jsonify, request

from auth import ACTIVE_STATUSES, require_hr
from db import db_cursor
from setup_career import load_career
from setup_employees import PREVIOUS_EMPLOYMENT_TABLE, ensure_employee_details
from uploads_util import read_pdf, store_pdf

employees = Blueprint("employees", __name__, url_prefix="/api/hr")

# form key: (database column, label, maximum length)
FIELDS = {
    "firstName": ("first_name", "First name", 60),
    "middleName": ("middle_name", "Middle name", 60),
    "lastName": ("last_name", "Last name", 60),
    "officialEmail": ("official_email", "Company Email ID", 160),
    "personalEmail": ("personal_email", "Personal email id", 160),
    "contactNumber": ("contact_number", "Contact no.", 40),
    "emergencyContact": ("emergency_contact", "Emergency contact no.", 120),
    "emergencyContactName": ("emergency_contact_name", "Name (Emergency contact no.)", 120),
    "emergencyContactRelation": ("emergency_contact_relation", "Relation (emergency contact no.)", 80),
    "fatherName": ("father_name", "Father's name", 120),
    "motherName": ("mother_name", "Mother's name", 120),
    "language": ("language", "Language", 80),
    "address": ("residential_address", "Address", 255),
    "gender": ("gender", "Gender", 20),
    "employeeCode": ("employee_code", "Employee Code", 20),
    "dateOfBirth": ("date_of_birth", "DOB Official", 10),
    "birthCountry": ("birth_country", "Country of Birth", 80),
    "birthState": ("birth_state", "State of Birth", 80),
    "birthCity": ("birth_city", "City of Birth", 80),
    "bloodGroup": ("blood_group", "Blood Group", 10),
    "reservationCategory": ("reservation_category", "Reservation Category", 40),
    "maritalStatus": ("marital_status", "Marital Status", 40),
    "religion": ("religion", "Religion", 80),
    "nationality": ("nationality", "Nationality", 80),
    "joiningDate": ("joining_date", "Date of Joining", 10),
    "departmentId": ("department_id", "Department", 10),
    "level": ("employee_level", "Employee level", 20),
    "grade": ("employee_grade", "Grade", 10),
    "designation": ("designation", "Designation", 80),
    "jobRole": ("job_role", "Role", 80),
    "skipLineManagerId": ("skip_line_manager_id", "Skip Level Manager", 10),
    "managerId": ("manager_id", "Line Manager", 10),
    "managerId2": ("manager_id_2", "Second reporting manager", 10),
    "hrContactId": ("hr_contact_id", "HR contact", 10),
    "workLocation": ("work_location", "Base Location", 160),
    "workMode": ("work_mode", "Work mode", 40),
    "status": ("employment_status", "Employment status", 40),
    "employmentType": ("employment_type", "Employment Type", 40),
    "shift": ("shift_name", "Shift", 60),
    "probationMonths": ("probation_months", "Probation (months)", 2),
    "nextAnnualAppraisal": ("next_annual_appraisal", "Next Annual Appraisal", 10),
    "nextFeedbackAppraisal": ("next_feedback_appraisal", "Next Feedback Appraisal", 10),
    "totalExpYears": ("total_exp_years", "Total Exp (Years)", 8),
    "relevantExpYears": ("relevant_exp_years", "Relevant Exp (Years)", 8),
    "publicUrlAccess": ("public_url_access", "Public URL Access", 10),
    "pfAccount": ("pf_account", "PF A/c No.", 40),
    "panNumber": ("pan_number", "PAN Number", 20),
    "uanNumber": ("uan_number", "UAN Number", 20),
}
LABELS = {column: label for column, label, _ in FIELDS.values()}
LABELS["full_name"] = "Full name"
REQUIRED_ON_CREATE = (
    "firstName", "middleName", "lastName", "officialEmail", "personalEmail", "contactNumber",
    "dateOfBirth", "gender", "birthCountry", "birthState", "birthCity", "bloodGroup",
    "reservationCategory", "maritalStatus", "religion", "nationality", "joiningDate",
    "departmentId", "level", "grade", "designation", "jobRole", "managerId", "skipLineManagerId",
    "workLocation", "nextAnnualAppraisal", "nextFeedbackAppraisal", "totalExpYears",
    "relevantExpYears", "pfAccount", "panNumber", "uanNumber",
)
# Form keys whose allowed values come from the form_options table.
OPTION_LISTS = {
    "level": "level", "workLocation": "work_location", "workMode": "work_mode",
    "status": "status", "employmentType": "employment_type", "shift": "shift",
    "gender": "gender", "bloodGroup": "blood_group", "reservationCategory": "reservation_category",
    "maritalStatus": "marital_status", "publicUrlAccess": "public_url_access",
    "accountType": "account_type",
}

def as_text(value):
    if value is None or value == "":
        return None
    return value.isoformat() if isinstance(value, date) else str(value)


def person_name(cursor, employee_id):
    cursor.execute("SELECT full_name FROM employees WHERE id = %s", (employee_id,))
    row = cursor.fetchone()
    return row["full_name"] if row else None


def display(cursor, column, value):
    """What a stored value looks like to a person (ids become names)."""
    if value is None:
        return None
    if column in ("manager_id", "manager_id_2", "skip_line_manager_id", "hr_contact_id"):
        return person_name(cursor, value)
    if column == "department_id":
        cursor.execute("SELECT name FROM departments WHERE id = %s", (value,))
        row = cursor.fetchone()
        return row["name"] if row else None
    return value


def apply_value(cursor, employee_id, column, value):
    """Write one column and keep everything that depends on it in step."""
    if column not in LABELS:
        raise ValueError("Unknown column")
    cursor.execute(
        f"UPDATE employees SET {column} = %s, record_version = record_version + 1 WHERE id = %s",
        (value, employee_id),
    )
    if column == "manager_id":
        cursor.execute("UPDATE employees SET reporting_manager = %s WHERE id = %s",
                       (display(cursor, column, value), employee_id))
    elif column == "manager_id_2":
        cursor.execute("UPDATE employees SET reporting_manager_2 = %s WHERE id = %s",
                       (display(cursor, column, value), employee_id))
    elif column == "skip_line_manager_id":
        cursor.execute("UPDATE employees SET skip_line_manager = %s WHERE id = %s",
                       (display(cursor, column, value), employee_id))
    elif column == "full_name":
        cursor.execute("UPDATE employees SET initials = NULL WHERE id = %s", (employee_id,))
        cursor.execute("UPDATE employees SET reporting_manager = %s WHERE manager_id = %s", (value, employee_id))
        cursor.execute("UPDATE employees SET reporting_manager_2 = %s WHERE manager_id_2 = %s", (value, employee_id))
        cursor.execute("UPDATE employees SET skip_line_manager = %s WHERE skip_line_manager_id = %s", (value, employee_id))
    elif column == "employment_status" and value not in ACTIVE_STATUSES:
        cursor.execute("UPDATE sessions SET revoked_at = UTC_TIMESTAMP() WHERE employee_id = %s AND revoked_at IS NULL",
                       (employee_id,))


def apply_due_employee_changes():
    """Changes dated in the future are written to the record when their day arrives."""
    ensure_skip_line_manager()
    with db_cursor(commit=True) as cursor:
        cursor.execute(
            """
            SELECT c.id, c.field_name, c.new_value, b.employee_id
            FROM employee_changes c
            JOIN employee_change_batches b ON b.id = c.batch_id
            WHERE c.applied_at IS NULL AND c.cancelled_at IS NULL AND b.effective_date <= CURDATE()
            ORDER BY b.effective_date, c.id
            FOR UPDATE
            """
        )
        for row in cursor.fetchall():
            apply_value(cursor, row["employee_id"], row["field_name"], row["new_value"])
            cursor.execute("UPDATE employee_changes SET applied_at = NOW() WHERE id = %s", (row["id"],))


@employees.before_app_request
def apply_due_changes():
    ensure_skip_line_manager()
    apply_due_employee_changes()


def creates_cycle(cursor, employee_id, manager_ids):
    """True if a chosen manager already reports, through either manager, to this employee."""
    stack = [int(manager_id) for manager_id in manager_ids if manager_id]
    seen = set()
    while stack:
        manager_id = stack.pop()
        if manager_id == employee_id:
            return True
        if manager_id in seen:
            continue
        seen.add(manager_id)
        cursor.execute(
            "SELECT manager_id, manager_id_2, skip_line_manager_id FROM employees WHERE id = %s",
            (manager_id,),
        )
        row = cursor.fetchone()
        if row:
            stack.extend(
                item for item in (row["manager_id"], row["manager_id_2"], row.get("skip_line_manager_id")) if item
            )
    return False


def email_taken(cursor, email, employee_id):
    cursor.execute("SELECT 1 FROM employees WHERE official_email = %s AND id <> %s", (email, employee_id or 0))
    if cursor.fetchone():
        return True
    cursor.execute(
        """
        SELECT 1 FROM employee_changes c JOIN employee_change_batches b ON b.id = c.batch_id
        WHERE c.field_name = 'official_email' AND c.new_value = %s AND b.employee_id <> %s
          AND c.applied_at IS NULL AND c.cancelled_at IS NULL
        """,
        (email, employee_id or 0),
    )
    return cursor.fetchone() is not None


def validate(cursor, data, current):
    """Returns (values by column, errors by form key). `current` is None when creating."""
    values, errors = {}, {}
    employee_id = current["id"] if current else None
    for key, (column, label, limit) in FIELDS.items():
        value = str(data.get(key) or "").strip() or None
        values[column] = value
        before = as_text(current[column]) if current else None
        if value is None:
            required = key in REQUIRED_ON_CREATE and (current is None or before is not None)
            if key == "employeeCode" and current is None:
                required = True
            if key == "dateOfBirth":
                required = True
            if required or (current and key == "status"):
                errors[key] = f"{label} is required."
            continue
        if key == "employeeCode" and current is not None:
            continue
        if value == before:
            continue
        if len(value) > limit:
            errors[key] = f"{label} is too long."
        elif key in ("officialEmail", "personalEmail"):
            values[column] = value = value.lower()
            if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", value):
                errors[key] = "Enter a valid email address."
            elif key == "officialEmail" and email_taken(cursor, value, employee_id):
                errors[key] = "Another employee already uses this email."
        elif key == "contactNumber" and not re.fullmatch(r"\+?[\d\s-]{7,20}", value):
            errors[key] = "Enter a valid phone number."
        elif key in ("dateOfBirth", "joiningDate", "nextAnnualAppraisal", "nextFeedbackAppraisal"):
            try:
                parsed = date.fromisoformat(value)
                if key == "dateOfBirth" and parsed >= date.today():
                    errors[key] = "Date of birth must be in the past."
            except ValueError:
                errors[key] = "Enter a valid date."
        elif key in ("totalExpYears", "relevantExpYears"):
            try:
                amount = Decimal(value)
                if not amount.is_finite() or amount < 0 or amount > 60:
                    raise InvalidOperation
                values[column] = str(amount.quantize(Decimal("0.01")))
            except InvalidOperation:
                errors[key] = "Enter experience in years."
        elif key == "probationMonths":
            if not value.isdigit() or int(value) > 24:
                errors[key] = "Enter a number from 0 to 24."
        elif key == "departmentId":
            if not value.isdigit() or display(cursor, column, value) is None:
                errors[key] = "Choose a department."
        elif key in ("managerId", "managerId2", "skipLineManagerId", "hrContactId"):
            hr_only = (
                " AND employment_status = 'Active' AND (role = 'hr' OR department_id = (SELECT id FROM departments WHERE name = 'HR'))"
                if key == "hrContactId"
                else " AND employment_status IN ('Active', 'Probation')"
            )
            cursor.execute(
                f"SELECT 1 FROM employees WHERE id = %s{hr_only}",
                (value,),
            )
            if not cursor.fetchone():
                errors[key] = f"Choose an active {'HR contact' if hr_only else 'manager'}."
            elif key in ("managerId", "managerId2", "skipLineManagerId") and employee_id and int(value) == employee_id:
                errors[key] = "An employee cannot report to themselves."
            elif key in ("managerId", "managerId2", "skipLineManagerId") and employee_id and creates_cycle(cursor, employee_id, [value]):
                errors[key] = "This would make a circular reporting line."
        elif key == "employeeCode":
            values[column] = value = value.upper()
            if not re.fullmatch(r"ELS-[A-Z0-9]{1,12}", value):
                errors[key] = "Employee ID must start with ELS-."
            else:
                cursor.execute(
                    "SELECT 1 FROM employees WHERE employee_code = %s AND id <> %s",
                    (value, employee_id or 0),
                )
                if cursor.fetchone():
                    errors[key] = "This employee ID is already used."
        elif key in OPTION_LISTS:
            cursor.execute("SELECT 1 FROM form_options WHERE list_key = %s AND value = %s",
                           (OPTION_LISTS[key], value))
            if not cursor.fetchone():
                errors[key] = f"Choose a value from the {label.lower()} list."
    level = values.get("employee_level")
    grade = values.get("employee_grade")
    designation = values.get("designation")
    if not level:
        errors["level"] = "Choose a level."
    if not grade:
        errors["grade"] = "Choose a grade."
    if level and grade:
        cursor.execute(
            "SELECT 1 FROM career_structure WHERE career_level = %s AND grade = %s LIMIT 1",
            (level, grade),
        )
        if not cursor.fetchone():
            errors["grade"] = "Choose a grade for this level."
    if grade and designation:
        cursor.execute(
            "SELECT 1 FROM career_structure WHERE grade = %s AND designation = %s",
            (grade, designation),
        )
        if not cursor.fetchone():
            errors["designation"] = "Choose a designation for this grade."
    elif not designation:
        errors["designation"] = "Choose a designation."
    if values.get("manager_id") and values.get("manager_id") == values.get("manager_id_2"):
        errors["managerId2"] = "Choose a different second reporting manager."
    if values.get("skip_line_manager_id") and values.get("skip_line_manager_id") in (
        values.get("manager_id"),
        values.get("manager_id_2"),
    ):
        errors["skipLineManagerId"] = "Choose a skip line manager who is not the reporting manager."
    first = values.get("first_name") or (current.get("first_name") if current else None)
    middle = values.get("middle_name") if "middleName" in data or not current else current.get("middle_name")
    last = values.get("last_name") or (current.get("last_name") if current else None)
    if current and not values.get("first_name"):
        first = current.get("first_name")
    if current and "middleName" not in data:
        middle = current.get("middle_name")
    if current and not values.get("last_name"):
        last = current.get("last_name")
    full_name = " ".join(part for part in (first, middle, last) if part)
    if full_name:
        values["full_name"] = full_name[:120]
    return values, errors


PREVIOUS_TYPES = ("Full-time", "Part-time", "Contract", "Internship")
# form key: (database column, label, maximum length)
PREVIOUS_FIELDS = {
    "prevCompany": ("company_name", "Company Name", 160),
    "prevEmployeeCode": ("prev_employee_code", "Employee code", 40),
    "prevDesignation": ("designation", "Designation", 120),
    "prevJoiningDate": ("joining_date", "Joining date", 10),
    "prevLastWorkingDate": ("last_working_date", "Leaving date", 10),
    "prevCtc": ("last_drawn_ctc", "Previous CTC", 20),
    "prevReason": ("reason_for_leaving", "Reason for leaving", 500),
    "prevEmployerAddress": ("employer_address", "Employer address", 255),
}
EDUCATION_FIELDS = {
    "twelfthBoard": ("twelfth_board", "12th board Name", 120),
    "twelfthPercentage": ("twelfth_percentage", "12th board percentage", 20),
    "graduationDegree": ("graduation_degree", "Graduation Degree", 120),
    "graduationCollege": ("graduation_college", "University/College Name", 160),
    "graduationScore": ("graduation_score", "Percentile/CGP", 20),
    "pgDegree": ("pg_degree", "Postgraduation Degree", 120),
    "pgCollege": ("pg_college", "University/College Name", 160),
    "pgScore": ("pg_score", "Percentile/CGP", 20),
}
BANK_FIELDS = {
    "accountHolder": ("account_holder", "Account Holder Name", 120),
    "bankName": ("bank_name", "Bank Name", 120),
    "accountNumber": ("account_number", "Bank Account Number", 40),
    "ifscCode": ("ifsc_code", "IFSC Code", 20),
    "branchName": ("branch_name", "Branch Name", 120),
    "accountType": ("account_type", "Account Type", 20),
}
_previous_ready = False
_skip_line_ready = False


def ensure_skip_line_manager():
    """Add skip-line manager columns, and fill them from each manager's manager once."""
    global _skip_line_ready
    if _skip_line_ready:
        return
    with db_cursor(commit=True) as cursor:
        cursor.execute("SHOW COLUMNS FROM employees LIKE 'skip_line_manager_id'")
        added = not cursor.fetchone()
        if added:
            try:
                cursor.execute("ALTER TABLE employees ADD COLUMN skip_line_manager_id INT NULL")
            except pymysql.err.OperationalError as error:
                if error.args[0] != 1060:
                    raise
        cursor.execute("SHOW COLUMNS FROM employees LIKE 'skip_line_manager'")
        if not cursor.fetchone():
            try:
                cursor.execute("ALTER TABLE employees ADD COLUMN skip_line_manager VARCHAR(120) NULL")
            except pymysql.err.OperationalError as error:
                if error.args[0] != 1060:
                    raise
            added = True
        if added:
            cursor.execute(
                """
                UPDATE employees e
                JOIN employees m ON m.id = e.manager_id
                JOIN employees s ON s.id = m.manager_id
                SET e.skip_line_manager_id = s.id, e.skip_line_manager = s.full_name
                WHERE e.skip_line_manager_id IS NULL AND m.manager_id IS NOT NULL AND s.id <> e.id
                """
            )
    _skip_line_ready = True


def ensure_previous_employment():
    global _previous_ready
    if _previous_ready:
        return
    ensure_employee_details()
    with db_cursor(commit=True) as cursor:
        cursor.execute("SHOW COLUMNS FROM employees LIKE 'has_past_experience'")
        if not cursor.fetchone():
            cursor.execute("ALTER TABLE employees ADD COLUMN has_past_experience TINYINT(1) NULL")
        cursor.execute(PREVIOUS_EMPLOYMENT_TABLE)
    _previous_ready = True


def experience_months(start, end):
    """Whole months worked, counting the last working day."""
    after = end + timedelta(days=1)
    months = (after.year - start.year) * 12 + after.month - start.month
    anniversary = min(start.day, monthrange(after.year, after.month)[1])
    if after.day < anniversary:
        months -= 1
    return max(months, 0)


def experience_label(start, end):
    months = experience_months(start, end)
    if not months:
        days = (end - start).days + 1
        return f"{days} day{'s' if days != 1 else ''}"
    years, rest = divmod(months, 12)
    parts = []
    if years:
        parts.append(f"{years} year{'s' if years != 1 else ''}")
    if rest:
        parts.append(f"{rest} month{'s' if rest != 1 else ''}")
    return " ".join(parts)


def validate_previous(data, values):
    """Returns (has_past_experience, previous employment by column, errors by form key)."""
    answer = str(data.get("hasPastExperience") or "").strip()
    if answer not in ("yes", "no"):
        return None, None, {"hasPastExperience": "Choose Yes or No."}
    if answer == "no":
        return 0, None, {}
    previous, errors = {}, {}
    for key, (column, label, limit) in PREVIOUS_FIELDS.items():
        raw = data.get(key)
        value = "" if raw is None else str(raw).strip()
        previous[column] = value
        if not value:
            errors[key] = f"{label} is required."
        elif len(value) > limit:
            errors[key] = f"{label} is too long."
        elif key in ("prevJoiningDate", "prevLastWorkingDate"):
            try:
                previous[column] = date.fromisoformat(value)
            except ValueError:
                errors[key] = "Enter a valid date."
        elif key == "prevCtc":
            try:
                amount = Decimal(value.replace(",", ""))
                if not amount.is_finite() or amount < 0 or amount >= Decimal("1000000000000"):
                    raise InvalidOperation
                previous[column] = amount.quantize(Decimal("0.01"))
            except InvalidOperation:
                errors[key] = "Enter a valid amount."
    start, end = previous["joining_date"], previous["last_working_date"]
    if isinstance(start, date) and isinstance(end, date):
        if end < start:
            errors["prevLastWorkingDate"] = "Leaving date cannot be before the joining date."
        else:
            try:
                joined = date.fromisoformat(values.get("joining_date") or "")
            except ValueError:
                joined = None
            if joined and end >= joined:
                errors["prevLastWorkingDate"] = "Leaving date must be before the joining date at Everlume."
            previous["experience_months"] = experience_months(start, end)
    return 1, previous, errors


def load_previous_employment(cursor, employee_id):
    cursor.execute("SELECT * FROM previous_employment WHERE employee_id = %s", (employee_id,))
    row = cursor.fetchone()
    if not row:
        return None
    return {
        "companyName": row["company_name"],
        "employeeCode": row.get("prev_employee_code"),
        "designation": row["designation"],
        "department": row.get("department"),
        "employmentType": row.get("employment_type"),
        "joiningDate": row["joining_date"].isoformat(),
        "lastWorkingDate": row["last_working_date"].isoformat(),
        "totalExperience": experience_label(row["joining_date"], row["last_working_date"]),
        "lastDrawnCtc": float(row["last_drawn_ctc"]),
        "reasonForLeaving": row["reason_for_leaving"],
        "employerAddress": row.get("employer_address"),
    }


def read_optional_block(data, fields):
    values, errors = {}, {}
    filled = False
    for key, (column, label, limit) in fields.items():
        value = str(data.get(key) or "").strip() or None
        values[column] = value
        if value:
            filled = True
            if len(value) > limit:
                errors[key] = f"{label} is too long."
    return (values if filled else None), errors


def load_block(cursor, table, fields, employee_id):
    cursor.execute(f"SELECT * FROM {table} WHERE employee_id = %s", (employee_id,))
    row = cursor.fetchone()
    if not row:
        return None
    return {key: row.get(column) for key, (column, _, _) in fields.items()}


def _iso(value):
    return value.isoformat() if value else None


def profile_information(cursor, employee_id):
    """Fields HR fills when creating an employee, plus previous employment and projects."""
    ensure_previous_employment()
    ensure_skip_line_manager()
    ensure_employee_details()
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
        return None
    from projects import employee_projects

    projects = employee_projects(cursor, employee_id)
    previous = load_previous_employment(cursor, employee_id)
    education = load_block(cursor, "employee_education", EDUCATION_FIELDS, employee_id)
    bank = load_block(cursor, "employee_bank_details", BANK_FIELDS, employee_id)
    managers = [name for name in (row.get("reporting_manager"), row.get("reporting_manager_2")) if name]
    return {
        "hasPastExperience": None if row.get("has_past_experience") is None else bool(row["has_past_experience"]),
        "previousEmployment": previous,
        "education": education,
        "bankDetails": bank,
        "employee": {
            "id": row["id"],
            "employeeCode": row["employee_code"],
            "fullName": row["full_name"],
            "firstName": row.get("first_name"),
            "middleName": row.get("middle_name"),
            "lastName": row.get("last_name"),
            "initials": row["initials"] or "".join(part[0] for part in row["full_name"].split()[:2]).upper(),
            "fatherName": row["father_name"],
            "motherName": row.get("mother_name"),
            "language": row.get("language"),
            "gender": row.get("gender"),
            "address": row["residential_address"],
            "officialEmail": row["official_email"],
            "personalEmail": row.get("personal_email"),
            "phone": row["contact_number"],
            "emergencyContact": row["emergency_contact"],
            "emergencyContactName": row.get("emergency_contact_name"),
            "emergencyContactRelation": row.get("emergency_contact_relation"),
            "dateOfBirth": _iso(row.get("date_of_birth")),
            "birthCountry": row.get("birth_country"),
            "birthState": row.get("birth_state"),
            "birthCity": row.get("birth_city"),
            "bloodGroup": row.get("blood_group"),
            "reservationCategory": row.get("reservation_category"),
            "maritalStatus": row.get("marital_status"),
            "religion": row.get("religion"),
            "nationality": row.get("nationality"),
            "jobRole": row.get("job_role"),
            "nextAnnualAppraisal": _iso(row.get("next_annual_appraisal")),
            "nextFeedbackAppraisal": _iso(row.get("next_feedback_appraisal")),
            "totalExpYears": as_text(row.get("total_exp_years")),
            "relevantExpYears": as_text(row.get("relevant_exp_years")),
            "publicUrlAccess": row.get("public_url_access"),
            "pfAccount": row.get("pf_account"),
            "panNumber": row.get("pan_number"),
            "uanNumber": row.get("uan_number"),
            "level": row["employee_level"],
            "grade": row.get("employee_grade"),
            "designation": row["designation"],
            "department": row["department"],
            "manager": " / ".join(managers) or None,
            "managerName": row.get("reporting_manager"),
            "managerName2": row.get("reporting_manager_2"),
            "skipLineManager": row.get("skip_line_manager"),
            "hrContact": person_name(cursor, row["hr_contact_id"]) if row.get("hr_contact_id") else None,
            "location": row["work_location"],
            "workMode": row.get("work_mode"),
            "shift": row.get("shift_name"),
            "employmentType": row.get("employment_type"),
            "probationMonths": row.get("probation_months"),
            "joiningDate": _iso(row["joining_date"]),
            "status": row["employment_status"],
        },
        "projects": projects,
    }


def read_submission(cursor):
    """The multipart form: a JSON 'data' field plus matching 'files' and 'categories'."""
    try:
        data = json.loads(request.form.get("data") or "{}")
    except ValueError:
        data = {}
    cursor.execute("SELECT type_key, label FROM document_categories")
    categories = {row["type_key"]: row["label"] for row in cursor.fetchall()}
    files, keys = request.files.getlist("files"), request.form.getlist("categories")
    documents, problem = [], None
    for upload, key in zip(files, keys):
        name, content, error = read_pdf(upload)
        if key not in categories:
            error = "Choose a category for each document."
        if error:
            problem = f"{upload.filename}: {error}"
            break
        documents.append((key, categories[key], name, content))
    return data if isinstance(data, dict) else {}, documents, problem


def save_documents(cursor, employee_id, documents):
    document_ids = []
    for key, label, name, content in documents:
        stored = store_pdf(name, content)
        cursor.execute(
            """
            INSERT INTO documents (employee_id, source, category_key, category_label, document_name, status)
            VALUES (%s, 'issued', %s, %s, %s, 'Issued')
            """,
            (employee_id, key, label, name[:180]),
        )
        document_id = cursor.lastrowid
        cursor.execute(
            """
            INSERT INTO document_versions (document_id, version_number, original_filename, stored_filename, file_size)
            VALUES (%s, 1, %s, %s, %s)
            """,
            (document_id, name, stored, len(content)),
        )
        document_ids.append(document_id)
    return document_ids


def save_project_assignments(cursor, employee_id, data):
    from setup_projects import ensure_projects

    ensure_projects()
    cursor.execute("SHOW COLUMNS FROM project_members LIKE 'project_role'")
    if not cursor.fetchone():
        try:
            cursor.execute("ALTER TABLE project_members ADD COLUMN project_role VARCHAR(80) NULL")
        except pymysql.err.OperationalError as error:
            if error.args[0] != 1060:
                raise
    assignments = data.get("projectAssignments") or []
    if not isinstance(assignments, list):
        return
    for item in assignments:
        if not isinstance(item, dict):
            continue
        try:
            project_id = int(item.get("projectId"))
        except (TypeError, ValueError):
            continue
        role = str(item.get("role") or "").strip()[:80] or None
        cursor.execute("SELECT 1 FROM projects WHERE id = %s", (project_id,))
        if not cursor.fetchone():
            continue
        cursor.execute(
            """
            INSERT INTO project_members (project_id, employee_id, project_role)
            VALUES (%s, %s, %s)
            ON DUPLICATE KEY UPDATE project_role = VALUES(project_role)
            """,
            (project_id, employee_id, role),
        )


def invalid(errors):
    return jsonify({"error": "Check the highlighted fields.", "fields": errors}), 400


@employees.get("/form-options")
@require_hr
def form_options():
    with db_cursor() as cursor:
        cursor.execute("SELECT list_key, value FROM form_options ORDER BY list_key, sort_order")
        lists = {}
        for row in cursor.fetchall():
            lists.setdefault(row["list_key"], []).append(row["value"])
        cursor.execute("SELECT id, name FROM departments ORDER BY id")
        departments = cursor.fetchall()
        cursor.execute("SELECT type_key AS `key`, label FROM document_categories ORDER BY sort_order")
        categories = cursor.fetchall()
        career = load_career(cursor)
        cursor.execute(
            """
            SELECT e.id, e.full_name AS name, e.employee_code AS code, e.role,
                   e.employment_status AS status, d.name AS department
            FROM employees e LEFT JOIN departments d ON d.id = e.department_id
            WHERE e.employment_status IN ('Active', 'Probation') ORDER BY e.full_name
            """
        )
        people = cursor.fetchall()
        from setup_projects import ensure_projects

        ensure_projects()
        cursor.execute(
            """
            SELECT p.id, p.name, mgr.full_name AS projectManager
            FROM projects p
            LEFT JOIN employees mgr ON mgr.id = p.project_manager_id
            ORDER BY p.name
            """
        )
        projects = cursor.fetchall()
    return jsonify({"lists": lists, "departments": departments, "categories": categories,
                    "career": career, "people": people, "projects": projects})


@employees.get("/directory")
@require_hr
def directory():
    """Every employee, including inactive ones and future joiners."""
    where, params = ["1 = 1"], []
    search = (request.args.get("search") or "").strip()
    if search:
        where.append("(e.full_name LIKE %s OR e.employee_code LIKE %s OR e.official_email LIKE %s OR d.name LIKE %s)")
        params.extend([f"%{search}%"] * 4)
    if request.args.get("departmentId", type=int):
        where.append("e.department_id = %s")
        params.append(request.args.get("departmentId", type=int))
    if request.args.get("status"):
        where.append("e.employment_status = %s")
        params.append(request.args.get("status"))
    with db_cursor() as cursor:
        cursor.execute(
            f"""
            SELECT e.id, e.employee_code AS employeeCode, e.full_name AS fullName,
                   e.official_email AS officialEmail, d.name AS department,
                   e.joining_date AS joiningDate, e.employment_status AS status
            FROM employees e LEFT JOIN departments d ON d.id = e.department_id
            WHERE {' AND '.join(where)}
            ORDER BY e.employee_code
            """,
            params,
        )
        rows = cursor.fetchall()
    for row in rows:
        row["joiningDate"] = as_text(row["joiningDate"])
    return jsonify({"employees": rows})


@employees.get("/directory/<int:employee_id>")
@require_hr
def editable_record(employee_id):
    ensure_skip_line_manager()
    ensure_employee_details()
    with db_cursor() as cursor:
        cursor.execute("SELECT * FROM employees WHERE id = %s", (employee_id,))
        row = cursor.fetchone()
        if not row:
            return jsonify({"error": "Employee not found."}), 404
        cursor.execute(
            """
            SELECT c.id, c.field_name, c.new_label, b.effective_date
            FROM employee_changes c JOIN employee_change_batches b ON b.id = c.batch_id
            WHERE b.employee_id = %s AND c.applied_at IS NULL AND c.cancelled_at IS NULL
            ORDER BY b.effective_date
            """,
            (employee_id,),
        )
        scheduled = [
            {"id": item["id"], "field": LABELS[item["field_name"]], "value": item["new_label"],
             "effectiveDate": as_text(item["effective_date"])}
            for item in cursor.fetchall()
        ]
    return jsonify({
        "id": row["id"],
        "employeeCode": row["employee_code"],
        "version": row["record_version"],
        "isSelf": row["id"] == g.session["employee_id"],
        "managerName": row["reporting_manager"],
        "managerName2": row.get("reporting_manager_2"),
        "skipLineManager": row.get("skip_line_manager"),
        "values": {key: as_text(row[column]) or "" for key, (column, _, _) in FIELDS.items()},
        "scheduled": scheduled,
    })


@employees.post("/directory")
@require_hr
def create_employee():
    # Shown to HR once; only the hash is stored.
    password = secrets.token_urlsafe(9)
    hashed = bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
    ensure_previous_employment()
    ensure_skip_line_manager()
    ensure_employee_details()
    document_ids = []
    try:
        with db_cursor(commit=True) as cursor:
            data, documents, problem = read_submission(cursor)
            values, errors = validate(cursor, data, None)
            has_past, previous, previous_errors = validate_previous(data, values)
            education, education_errors = read_optional_block(data, EDUCATION_FIELDS)
            bank, bank_errors = read_optional_block(data, BANK_FIELDS)
            if bank and bank.get("account_type") and bank["account_type"] not in ("Savings", "Current"):
                bank_errors["accountType"] = "Choose Savings or Current."
            errors.update(previous_errors)
            errors.update(education_errors)
            errors.update(bank_errors)
            if problem:
                errors["documents"] = problem
            if errors:
                return invalid(errors)
            values["employment_status"] = values["employment_status"] or "Active"
            if values["employment_status"] != "Probation":
                values["probation_months"] = None
            elif not values.get("probation_months"):
                return invalid({"probationMonths": "Enter the probation period in months."})
            values["reporting_manager"] = person_name(cursor, values["manager_id"])
            values["reporting_manager_2"] = person_name(cursor, values["manager_id_2"]) if values.get("manager_id_2") else None
            values["skip_line_manager"] = (
                person_name(cursor, values["skip_line_manager_id"]) if values.get("skip_line_manager_id") else None
            )
            values["has_past_experience"] = has_past
            columns = ", ".join(values)
            marks = ", ".join(["%s"] * len(values))
            cursor.execute(f"INSERT INTO employees ({columns}) VALUES ({marks})", list(values.values()))
            employee_id = cursor.lastrowid
            if previous:
                previous["employee_id"] = employee_id
                columns = ", ".join(previous)
                marks = ", ".join(["%s"] * len(previous))
                cursor.execute(f"INSERT INTO previous_employment ({columns}) VALUES ({marks})", list(previous.values()))
            if education:
                education["employee_id"] = employee_id
                columns = ", ".join(education)
                marks = ", ".join(["%s"] * len(education))
                cursor.execute(f"INSERT INTO employee_education ({columns}) VALUES ({marks})", list(education.values()))
            if bank:
                bank["employee_id"] = employee_id
                columns = ", ".join(bank)
                marks = ", ".join(["%s"] * len(bank))
                cursor.execute(f"INSERT INTO employee_bank_details ({columns}) VALUES ({marks})", list(bank.values()))
            save_project_assignments(cursor, employee_id, data)
            cursor.execute(
                "INSERT INTO employee_credentials (employee_id, password_hash, must_change_password) VALUES (%s, %s, 1)",
                (employee_id, hashed),
            )
            document_ids = save_documents(cursor, employee_id, documents)
    except pymysql.IntegrityError:
        return jsonify({"error": "Another record was saved at the same time. Press Save again."}), 409
    return jsonify({
        "id": employee_id,
        "employeeCode": values["employee_code"],
        "fullName": values["full_name"],
        "officialEmail": values["official_email"],
        "temporaryPassword": password,
        "documents": len(documents),
    }), 201


@employees.put("/directory/<int:employee_id>")
@require_hr
def update_employee(employee_id):
    if employee_id == g.session["employee_id"]:
        return jsonify({"error": "You cannot edit your own record. Ask another HR user."}), 403
    ensure_skip_line_manager()
    with db_cursor(commit=True) as cursor:
        cursor.execute("SELECT * FROM employees WHERE id = %s FOR UPDATE", (employee_id,))
        current = cursor.fetchone()
        if not current:
            return jsonify({"error": "Employee not found."}), 404
        data, documents, problem = read_submission(cursor)
        if str(data.get("version")) != str(current["record_version"]):
            return jsonify({"error": "This record changed after you opened it. Reload and try again."}), 409

        values, errors = validate(cursor, data, current)
        reason = str(data.get("reason") or "").strip()[:500]
        if not reason:
            errors["reason"] = "Enter a reason for the change."
        try:
            effective = date.fromisoformat(str(data.get("effectiveDate")))
        except ValueError:
            errors["effectiveDate"] = "Choose an effective date."
        if problem:
            errors["documents"] = problem
        status = values.get("employment_status") or current["employment_status"]
        if status == "Probation" and not values.get("probation_months"):
            errors["probationMonths"] = "Enter the probation period in months."
        if errors:
            return invalid(errors)
        if status != "Probation":
            values["probation_months"] = None

        changed = {
            column: value
            for column, value in values.items()
            if column != "employee_code" and value != as_text(current[column])
        }
        if not changed and not documents:
            return jsonify({"error": "Nothing has changed."}), 400

        cursor.execute(
            """
            INSERT INTO employee_change_batches (employee_id, reason, effective_date, changed_by, documents_added)
            VALUES (%s, %s, %s, %s, %s)
            """,
            (employee_id, reason, effective, g.session["employee_id"], len(documents)),
        )
        batch_id = cursor.lastrowid
        due = effective <= date.today()
        saved = []
        for column, value in changed.items():
            # A newer change to the same field replaces one still waiting for its date.
            cursor.execute(
                """
                UPDATE employee_changes c JOIN employee_change_batches b ON b.id = c.batch_id
                SET c.cancelled_at = NOW()
                WHERE b.employee_id = %s AND c.field_name = %s AND c.applied_at IS NULL AND c.cancelled_at IS NULL
                """,
                (employee_id, column),
            )
            old = as_text(current[column])
            old_label = display(cursor, column, old)
            if column == "manager_id" and old is None:
                old_label = current["reporting_manager"]
            if column == "manager_id_2" and old is None:
                old_label = current.get("reporting_manager_2")
            if column == "skip_line_manager_id" and old is None:
                old_label = current.get("skip_line_manager")
            new_label = display(cursor, column, value)
            cursor.execute(
                f"""
                INSERT INTO employee_changes (batch_id, field_name, old_label, new_value, new_label, applied_at)
                VALUES (%s, %s, %s, %s, %s, {'NOW()' if due else 'NULL'})
                """,
                (batch_id, column, old_label, value, new_label),
            )
            if due:
                apply_value(cursor, employee_id, column, value)
            saved.append({"field": LABELS[column], "previous": old_label, "saved": new_label})
        if not due:
            cursor.execute("UPDATE employees SET record_version = record_version + 1 WHERE id = %s", (employee_id,))
        save_documents(cursor, employee_id, documents)
    return jsonify({
        "employeeCode": current["employee_code"],
        "fullName": current["full_name"],
        "effectiveDate": effective.isoformat(),
        "scheduled": not due,
        "changes": saved,
        "documents": len(documents),
    })


@employees.delete("/scheduled-changes/<int:change_id>")
@require_hr
def cancel_scheduled_change(change_id):
    with db_cursor(commit=True) as cursor:
        cursor.execute(
            """
            UPDATE employee_changes c JOIN employee_change_batches b ON b.id = c.batch_id
            SET c.cancelled_at = NOW()
            WHERE c.id = %s AND b.employee_id <> %s AND c.applied_at IS NULL AND c.cancelled_at IS NULL
            """,
            (change_id, g.session["employee_id"]),
        )
        if not cursor.rowcount:
            return jsonify({"error": "That change can no longer be cancelled."}), 409
    return jsonify({"ok": True})


def change_notifications(cursor, employee_id, batch_id=None):
    """The employee's view of HR edits, built from the change tables each time."""
    cursor.execute(
        """
        SELECT b.id, b.effective_date, b.documents_added, b.created_at,
               c.field_name, c.new_label, c.applied_at, c.cancelled_at
        FROM employee_change_batches b
        LEFT JOIN employee_changes c ON c.batch_id = b.id
        WHERE b.employee_id = %s AND (%s IS NULL OR b.id = %s)
        ORDER BY b.id, c.id
        """,
        (employee_id, batch_id, batch_id),
    )
    batches = {}
    for row in cursor.fetchall():
        batches.setdefault(row["id"], []).append(row)

    result = []
    for key, rows in batches.items():
        first = rows[0]
        fields = [row for row in rows if row["field_name"]]
        live = [row for row in fields if not row["cancelled_at"]]
        parts = [f"{LABELS[row['field_name']]}: {row['new_label'] or 'removed'}" for row in live]
        cancelled = [LABELS[row["field_name"]] for row in fields if row["cancelled_at"]]
        if first["documents_added"]:
            parts.append(f"{first['documents_added']} document(s) added")
        day = first["effective_date"].strftime("%d %b %Y").lstrip("0")
        body = f"{'; '.join(parts)}. Effective {day}." if parts else ""
        if cancelled:
            body += f" Cancelled before taking effect: {', '.join(cancelled)}."
        if fields and not live:
            title, status = "Profile change cancelled by HR", "Cancelled"
        elif any(not row["applied_at"] for row in live):
            title, status = "Profile change scheduled by HR", "Scheduled"
        else:
            title, status = "Profile updated by HR", "Saved"
        result.append({"id": key, "title": title, "status": status, "body": body.strip(),
                       "reference": f"HRC-{key:04d}", "createdAt": first["created_at"]})
    return result
