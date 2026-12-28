"""Columns and tables for HR's Create / Update Employee screens. Safe to run again."""
from db import db_cursor

NEW_COLUMNS = {
    "date_of_birth": "DATE NULL",
    "personal_email": "VARCHAR(160) NULL",
    "work_mode": "VARCHAR(40) NULL",
    "employment_type": "VARCHAR(40) NULL",
    "shift_name": "VARCHAR(60) NULL",
    "probation_months": "INT NULL",
    "manager_id": "INT NULL",
    "manager_id_2": "INT NULL",
    "reporting_manager_2": "VARCHAR(120) NULL",
    "hr_contact_id": "INT NULL",
    "record_version": "INT NOT NULL DEFAULT 1",
}

# Starting values only. The forms read these lists from MySQL.
OPTIONS = {
    "level": ["I", "II", "III", "IV"],
    "work_location": ["Gurugram", "Noida", "Bengaluru"],
    "work_mode": ["Office", "Hybrid", "Remote"],
    "status": ["Active", "Probation", "Inactive", "Exited"],
    "employment_type": ["Full-time", "Contract", "Intern"],
    "shift": ["General (09:00 - 18:00)"],
}

TABLES = [
    """
    CREATE TABLE IF NOT EXISTS form_options (
      list_key VARCHAR(40) NOT NULL,
      value VARCHAR(160) NOT NULL,
      sort_order INT NOT NULL,
      PRIMARY KEY (list_key, value)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS employee_change_batches (
      id INT AUTO_INCREMENT PRIMARY KEY,
      employee_id INT NOT NULL,
      reason VARCHAR(500) NOT NULL,
      effective_date DATE NOT NULL,
      changed_by INT NOT NULL,
      documents_added INT NOT NULL DEFAULT 0,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_change_batches_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS employee_changes (
      id INT AUTO_INCREMENT PRIMARY KEY,
      batch_id INT NOT NULL,
      field_name VARCHAR(60) NOT NULL,
      old_label VARCHAR(255) NULL,
      new_value VARCHAR(255) NULL,
      new_label VARCHAR(255) NULL,
      applied_at DATETIME NULL,
      cancelled_at DATETIME NULL,
      CONSTRAINT fk_changes_batch FOREIGN KEY (batch_id) REFERENCES employee_change_batches(id) ON DELETE CASCADE
    )
    """,
]


if __name__ == "__main__":
    with db_cursor(commit=True) as cursor:
        for column, definition in NEW_COLUMNS.items():
            cursor.execute("SHOW COLUMNS FROM employees LIKE %s", (column,))
            if not cursor.fetchone():
                cursor.execute(f"ALTER TABLE employees ADD COLUMN {column} {definition}")
        for statement in TABLES:
            cursor.execute(statement)
        for list_key, values in OPTIONS.items():
            for order, value in enumerate(values, start=1):
                cursor.execute("INSERT IGNORE INTO form_options VALUES (%s, %s, %s)", (list_key, value, order))
        # Who verified or rejected an uploaded document, and when.
        for column, definition in (("reviewed_by", "INT NULL"), ("reviewed_at", "DATETIME NULL")):
            cursor.execute("SHOW COLUMNS FROM documents LIKE %s", (column,))
            if not cursor.fetchone():
                cursor.execute(f"ALTER TABLE documents ADD COLUMN {column} {definition}")
        # Link typed manager names to the matching employee.
        cursor.execute(
            """
            UPDATE employees e JOIN employees m ON m.full_name = e.reporting_manager AND m.id <> e.id
            SET e.manager_id = m.id
            WHERE e.manager_id IS NULL
            """
        )
    print("Employee setup complete")
