"""Adds the CEO, manager roles and a reporting structure for testing. Safe to run again."""
import bcrypt

from db import db_cursor

DEMO_PASSWORD = "Everlume@123"
CEO_EMAIL = "vikram.sethi@everlume.example"

# Managers report to the CEO. Everyone else is placed under a manager for testing.
MANAGERS = {
    "neha.mehta@everlume.example": [
        "aditi.sharma@everlume.example",
        "rohan.mehta@everlume.example",
        "kabir.singh@everlume.example",
        "ishita.gupta@everlume.example",
        "kavita.nair@everlume.example",
    ],
    "sanya.kapoor@everlume.example": [
        "meera.iyer@everlume.example",
        "arjun.malhotra@everlume.example",
    ],
}


def column(cursor, table, name, definition):
    cursor.execute(f"SHOW COLUMNS FROM {table} LIKE %s", (name,))
    if not cursor.fetchone():
        cursor.execute(f"ALTER TABLE {table} ADD COLUMN {name} {definition}")


def employee_id(cursor, email):
    cursor.execute("SELECT id, full_name FROM employees WHERE official_email = %s", (email,))
    return cursor.fetchone()


if __name__ == "__main__":
    password_hash = bcrypt.hashpw(DEMO_PASSWORD.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
    with db_cursor(commit=True) as cursor:
        cursor.execute(
            "ALTER TABLE employees MODIFY role ENUM('employee', 'hr', 'manager', 'ceo') NOT NULL DEFAULT 'employee'"
        )
        for table in ("leaves_data", "wfh_requests", "attendance_corrections"):
            column(cursor, table, "reviewed_by", "INT NULL")
            column(cursor, table, "reviewed_at", "DATETIME NULL")
            column(cursor, table, "review_comment", "VARCHAR(500) NULL")

        cursor.execute("INSERT IGNORE INTO departments (name) VALUES ('Leadership')")
        cursor.execute("SELECT id FROM departments WHERE name = 'Leadership'")
        leadership = cursor.fetchone()["id"]

        ceo = employee_id(cursor, CEO_EMAIL)
        if not ceo:
            cursor.execute("SELECT COALESCE(MAX(CAST(SUBSTRING(employee_code, 5) AS UNSIGNED)), 0) + 1 AS n FROM employees")
            code = f"ELS-{int(cursor.fetchone()['n']):04d}"
            cursor.execute(
                """
                INSERT INTO employees (
                  employee_code, full_name, official_email, designation, employee_level,
                  department_id, joining_date, employment_status, role, initials
                ) VALUES (%s, 'Vikram Sethi', %s, 'Chief Executive Officer', 'M2', %s, '2018-04-01', 'Active', 'ceo', 'VS')
                """,
                (code, CEO_EMAIL, leadership),
            )
            ceo = {"id": cursor.lastrowid, "full_name": "Vikram Sethi"}
        else:
            cursor.execute(
                "UPDATE employees SET role = 'ceo', manager_id = NULL, reporting_manager = NULL WHERE id = %s",
                (ceo["id"],),
            )
        cursor.execute("SELECT id FROM employees")
        for person in cursor.fetchall():
            cursor.execute(
                "INSERT IGNORE INTO employee_credentials (employee_id, password_hash) VALUES (%s, %s)",
                (person["id"], password_hash),
            )

        for manager_email, reports in MANAGERS.items():
            manager = employee_id(cursor, manager_email)
            cursor.execute(
                "UPDATE employees SET role = 'manager', manager_id = %s, reporting_manager = %s WHERE id = %s",
                (ceo["id"], ceo["full_name"], manager["id"]),
            )
            for email in reports:
                person = employee_id(cursor, email)
                if person:
                    cursor.execute(
                        "UPDATE employees SET manager_id = %s, reporting_manager = %s WHERE id = %s",
                        (manager["id"], manager["full_name"], person["id"]),
                    )

    print("Manager setup complete")
