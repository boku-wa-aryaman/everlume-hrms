"""Tables for attendance shortfall, HR queries and reminders. Safe to run again."""
from db import db_cursor

# Starting values only. The app reads them from MySQL.
SETTINGS = {"day_total_hours": 9, "break_hours": 1, "weekly_min_hours": 40}

TABLES = [
    """
    CREATE TABLE IF NOT EXISTS attendance_settings (
      setting_key VARCHAR(40) PRIMARY KEY,
      value DECIMAL(5,2) NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS attendance_queries (
      id INT AUTO_INCREMENT PRIMARY KEY,
      employee_id INT NOT NULL,
      week_start DATE NOT NULL,
      status ENUM('Open', 'Resolved') NOT NULL DEFAULT 'Open',
      resolved_by INT NULL,
      resolved_at DATETIME NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY one_per_week (employee_id, week_start),
      CONSTRAINT fk_queries_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS attendance_query_messages (
      id INT AUTO_INCREMENT PRIMARY KEY,
      query_id INT NOT NULL,
      sender_id INT NOT NULL,
      kind ENUM('message', 'reminder', 'action') NOT NULL DEFAULT 'message',
      body VARCHAR(1000) NOT NULL,
      created_at DATETIME NOT NULL,
      CONSTRAINT fk_query_messages FOREIGN KEY (query_id) REFERENCES attendance_queries(id) ON DELETE CASCADE
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS email_outbox (
      id INT AUTO_INCREMENT PRIMARY KEY,
      employee_id INT NOT NULL,
      recipient VARCHAR(160) NOT NULL,
      subject VARCHAR(200) NOT NULL,
      body TEXT NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'Queued',
      created_at DATETIME NOT NULL,
      CONSTRAINT fk_outbox_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS hr_attendance_edits (
      id INT AUTO_INCREMENT PRIMARY KEY,
      employee_id INT NOT NULL,
      work_date DATE NOT NULL,
      description VARCHAR(300) NOT NULL,
      reason VARCHAR(500) NOT NULL,
      edited_by INT NOT NULL,
      created_at DATETIME NOT NULL,
      CONSTRAINT fk_edits_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
    )
    """,
]


if __name__ == "__main__":
    with db_cursor(commit=True) as cursor:
        for statement in TABLES:
            cursor.execute(statement)
        for key, value in SETTINGS.items():
            cursor.execute("INSERT IGNORE INTO attendance_settings VALUES (%s, %s)", (key, value))
    print("Attendance setup complete")
