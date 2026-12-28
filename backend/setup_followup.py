"""Renames employee IDs from EVL to ELS and adds password-change and notification flags. Safe to run again."""
from db import db_cursor


def column(cursor, table, name, definition):
    cursor.execute(f"SHOW COLUMNS FROM {table} LIKE %s", (name,))
    if not cursor.fetchone():
        cursor.execute(f"ALTER TABLE {table} ADD COLUMN {name} {definition}")


if __name__ == "__main__":
    with db_cursor(commit=True) as cursor:
        cursor.execute(
            "UPDATE employees SET employee_code = CONCAT('ELS-', SUBSTRING(employee_code, 5)) WHERE employee_code LIKE 'EVL-%'"
        )
        column(cursor, "employee_credentials", "must_change_password", "TINYINT(1) NOT NULL DEFAULT 0")
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS notification_reads (
              employee_id INT NOT NULL,
              notification_id VARCHAR(40) NOT NULL,
              PRIMARY KEY (employee_id, notification_id),
              CONSTRAINT fk_notification_reads_employee
                FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
            )
            """
        )
    print("Follow-up setup complete")
