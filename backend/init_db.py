from pathlib import Path

import bcrypt

from db import db_cursor, get_connection

ROOT = Path(__file__).resolve().parent.parent
SCHEMA_PATH = ROOT / "database" / "schema.sql"
DEMO_EMAIL = "aditi.sharma@everlume.example"
DEMO_PASSWORD = "Everlume@123"


def run_schema():
    sql = SCHEMA_PATH.read_text(encoding="utf-8")
    statements = [part.strip() for part in sql.split(";") if part.strip()]
    connection = get_connection(include_database=False)
    try:
        with connection.cursor() as cursor:
            for statement in statements:
                try:
                    cursor.execute(statement)
                except Exception as exc:
                    if not any(text in str(exc) for text in ("Duplicate key name", "Duplicate column name", "Duplicate foreign key")):
                        raise
        connection.commit()
    finally:
        connection.close()


def seed_employee():
    password_hash = bcrypt.hashpw(DEMO_PASSWORD.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
    with db_cursor(commit=True) as cursor:
        cursor.execute("SELECT id FROM employees WHERE official_email = %s", (DEMO_EMAIL,))
        existing = cursor.fetchone()
        if existing:
            employee_id = existing["id"]
            cursor.execute(
                "UPDATE employee_credentials SET password_hash = %s, failed_attempts = 0, locked_until = NULL WHERE employee_id = %s",
                (password_hash, employee_id),
            )
            print(f"Updated demo login for {DEMO_EMAIL}")
            return

        cursor.execute(
            """
            INSERT INTO employees (
              employee_code, full_name, father_name, residential_address, official_email,
              contact_number, emergency_contact, designation, employee_level, domain, team,
              joining_date, employment_status, reporting_manager, work_location, initials
            ) VALUES (
              %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s
            )
            """,
            (
                "ELS-0012",
                "Aditi Sharma",
                "Rajesh Sharma",
                "Gurugram, Haryana 122001",
                DEMO_EMAIL,
                "+91 9811122210",
                "Family contact on file",
                "Software Engineer",
                "E3",
                "IT",
                "Platform",
                "2024-07-15",
                "Active",
                "Neha Mehta",
                "Gurugram / Hybrid",
                "AS",
            ),
        )
        employee_id = cursor.lastrowid
        cursor.execute(
            "INSERT INTO employee_credentials (employee_id, password_hash) VALUES (%s, %s)",
            (employee_id, password_hash),
        )
        print(f"Seeded demo employee {DEMO_EMAIL}")


if __name__ == "__main__":
    run_schema()
    seed_employee()
    print("Database is ready.")
    print(f"Demo login: {DEMO_EMAIL} / {DEMO_PASSWORD}")
