"""Adds departments, roles and sample data for the HR portal. Safe to run again."""
import bcrypt

from db import db_cursor

HR_EMAIL = "kavita.nair@everlume.example"
DEMO_PASSWORD = "Everlume@123"
DEPARTMENTS = ["IT", "Marketing", "Sales", "HR"]

# Starting values only. After setup the app reads these lists from MySQL.
DOCUMENT_CATEGORIES = [
    ("personal", "Personal Documents"), ("educational", "Educational Documents"),
    ("employment", "Employment Documents"), ("identity_address", "Identity & Address Proof"),
    ("financial", "Financial Documents"), ("medical", "Medical Documents"),
    ("statutory", "Statutory Documents"), ("professional", "Professional Certifications"),
    ("experience", "Experience Documents"), ("employee_letters", "Employee Letters"),
    ("company_policies", "Company Policies"), ("other", "Other Documents"),
]
LEAVE_TYPES = [
    ("casual", "Casual Leave"), ("earned", "Earned Leave"),
    ("floating", "Floating Leave"), ("lwp", "Leave Without Pay"),
]

# code, name, designation, level, department, team, joined, status, manager
SAMPLE_EMPLOYEES = [
    ("ELS-0002", "Kavita Nair", "HR Manager", "M2", "HR", "People Operations", "2022-03-01", "Active", None),
    ("ELS-0009", "Neha Mehta", "Engineering Manager", "M1", "IT", "Platform", "2022-08-16", "Active", None),
    ("ELS-0018", "Rohan Mehta", "Analyst", "E2", "IT", "Security", "2025-01-06", "Active", "Priya Rao"),
    ("ELS-0025", "Kabir Singh", "IT Associate", "E1", "IT", "Support", "2026-09-14", "Probation", "Neha Mehta"),
    ("ELS-0026", "Ishita Gupta", "Developer", "E2", "IT", "Platform", "2025-06-02", "Active", "Neha Mehta"),
    ("ELS-0031", "Meera Iyer", "Marketing Executive", "E2", "Marketing", "Brand", "2025-02-10", "Active", None),
    ("ELS-0034", "Arjun Malhotra", "Sales Associate", "E1", "Sales", "Enterprise", "2026-10-05", "Probation", None),
    ("ELS-0037", "Sanya Kapoor", "Account Manager", "E3", "Sales", "Enterprise", "2024-11-18", "Active", None),
]

# reference, employee code, field, label, new value, reason
SAMPLE_REQUESTS = [
    ("PUR-SAMPLE-0001", "ELS-0018", "contact_number", "Contact number", "+91 9800000018", "New phone number"),
    ("PUR-SAMPLE-0002", "ELS-0031", "residential_address", "Residential address", "Noida, Uttar Pradesh 201301", "Moved house"),
]


def column_exists(cursor, table, column):
    cursor.execute(f"SHOW COLUMNS FROM {table} LIKE %s", (column,))
    return cursor.fetchone() is not None


def create_structure(cursor):
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS departments (
          id INT AUTO_INCREMENT PRIMARY KEY,
          name VARCHAR(80) NOT NULL UNIQUE
        )
        """
    )
    for name in DEPARTMENTS:
        cursor.execute("INSERT IGNORE INTO departments (name) VALUES (%s)", (name,))
    if not column_exists(cursor, "employees", "department_id"):
        cursor.execute(
            """
            ALTER TABLE employees
              ADD COLUMN department_id INT NULL,
              ADD CONSTRAINT fk_employees_department FOREIGN KEY (department_id) REFERENCES departments(id)
            """
        )
    if not column_exists(cursor, "employees", "role"):
        cursor.execute("ALTER TABLE employees ADD COLUMN role ENUM('employee', 'hr') NOT NULL DEFAULT 'employee'")
    if not column_exists(cursor, "profile_update_requests", "reviewed_by"):
        cursor.execute("ALTER TABLE profile_update_requests ADD COLUMN reviewed_by INT NULL")
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS project_assignments (
          id INT AUTO_INCREMENT PRIMARY KEY,
          employee_id INT NOT NULL,
          project_name VARCHAR(120) NOT NULL,
          project_role VARCHAR(80) NOT NULL,
          project_lead VARCHAR(120) NULL,
          start_date DATE NOT NULL,
          end_date DATE NULL,
          CONSTRAINT fk_projects_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
        )
        """
    )
    # Move the old free-text domain across to department_id.
    cursor.execute(
        """
        UPDATE employees e JOIN departments d ON d.name = e.domain
        SET e.department_id = d.id
        WHERE e.department_id IS NULL
        """
    )


def create_lookups(cursor):
    """Dropdown lists and request-edit tracking."""
    if not column_exists(cursor, "profile_update_requests", "updated_at"):
        cursor.execute("ALTER TABLE profile_update_requests ADD COLUMN updated_at DATETIME(6) NULL")
    for table, rows in (("document_categories", DOCUMENT_CATEGORIES), ("leave_types", LEAVE_TYPES)):
        cursor.execute(
            f"""
            CREATE TABLE IF NOT EXISTS {table} (
              type_key VARCHAR(40) PRIMARY KEY,
              label VARCHAR(80) NOT NULL,
              sort_order INT NOT NULL
            )
            """
        )
        for order, (key, label) in enumerate(rows, start=1):
            cursor.execute(
                f"INSERT IGNORE INTO {table} (type_key, label, sort_order) VALUES (%s, %s, %s)",
                (key, label, order),
            )


def seed(cursor):
    password_hash = bcrypt.hashpw(DEMO_PASSWORD.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
    cursor.execute("SELECT id, name FROM departments")
    department_ids = {row["name"]: row["id"] for row in cursor.fetchall()}

    for code, name, designation, level, department, team, joined, status, manager in SAMPLE_EMPLOYEES:
        email = f"{name.lower().replace(' ', '.')}@everlume.example"
        cursor.execute("SELECT id FROM employees WHERE employee_code = %s OR official_email = %s", (code, email))
        if cursor.fetchone():
            continue
        cursor.execute(
            """
            INSERT INTO employees (
              employee_code, full_name, official_email, designation, employee_level,
              department_id, team, joining_date, employment_status, reporting_manager
            ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (code, name, email, designation, level, department_ids[department], team, joined, status, manager),
        )

    cursor.execute("UPDATE employees SET role = 'hr' WHERE official_email = %s", (HR_EMAIL,))
    cursor.execute("SELECT id FROM employees WHERE official_email = %s", (HR_EMAIL,))
    hr_id = cursor.fetchone()["id"]
    cursor.execute(
        "INSERT IGNORE INTO employee_credentials (employee_id, password_hash) VALUES (%s, %s)",
        (hr_id, password_hash),
    )

    for reference, code, field, label, value, reason in SAMPLE_REQUESTS:
        cursor.execute("SELECT id FROM profile_update_requests WHERE reference_code = %s", (reference,))
        if cursor.fetchone():
            continue
        cursor.execute(f"SELECT id, {field} AS value FROM employees WHERE employee_code = %s", (code,))
        employee = cursor.fetchone()
        if not employee:
            continue
        cursor.execute(
            """
            INSERT INTO profile_update_requests (
              reference_code, employee_id, title, body, field_key, field_label,
              current_value, requested_value, reason
            ) VALUES (%s, %s, 'Profile update submitted', 'The request was submitted to HR.', %s, %s, %s, %s, %s)
            """,
            (reference, employee["id"], field, label, employee["value"], value, reason),
        )

    cursor.execute("SELECT id FROM employees WHERE employee_code = 'ELS-0012'")
    aditi = cursor.fetchone()
    if aditi:
        cursor.execute("SELECT COUNT(*) AS total FROM project_assignments WHERE employee_id = %s", (aditi["id"],))
        if not cursor.fetchone()["total"]:
            for project in [
                ("Platform Modernization", "Engineer", "Neha Mehta", "2026-09-01", None),
                ("HRMS Integration", "Contributor", "Neha Mehta", "2026-02-01", "2026-08-31"),
            ]:
                cursor.execute(
                    """
                    INSERT INTO project_assignments
                      (employee_id, project_name, project_role, project_lead, start_date, end_date)
                    VALUES (%s, %s, %s, %s, %s, %s)
                    """,
                    (aditi["id"], *project),
                )


if __name__ == "__main__":
    with db_cursor(commit=True) as cursor:
        create_structure(cursor)
        create_lookups(cursor)
    with db_cursor(commit=True) as cursor:
        seed(cursor)
    print("HR setup complete")
    print(f"HR login: {HR_EMAIL} / {DEMO_PASSWORD}")
