"""Projects, their departments, and their members. Safe to run again."""
from db import db_cursor

TABLES = [
    """
    CREATE TABLE IF NOT EXISTS projects (
      id INT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      description VARCHAR(1000) NULL,
      start_date DATE NOT NULL,
      end_date DATE NULL,
      project_manager_id INT NULL,
      created_by INT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS project_departments (
      project_id INT NOT NULL,
      department_id INT NOT NULL,
      PRIMARY KEY (project_id, department_id),
      CONSTRAINT fk_project_departments_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      CONSTRAINT fk_project_departments_department FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE CASCADE
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS project_members (
      project_id INT NOT NULL,
      employee_id INT NOT NULL,
      PRIMARY KEY (project_id, employee_id),
      CONSTRAINT fk_project_members_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      CONSTRAINT fk_project_members_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
    )
    """,
]

_ready = False


def ensure_projects():
    global _ready
    if _ready:
        return
    with db_cursor(commit=True) as cursor:
        for statement in TABLES:
            cursor.execute(statement)
        cursor.execute("SHOW COLUMNS FROM projects LIKE 'project_manager_id'")
        if not cursor.fetchone():
            try:
                cursor.execute("ALTER TABLE projects ADD COLUMN project_manager_id INT NULL")
            except Exception as error:
                if getattr(error, "args", [None])[0] != 1060:
                    raise
        cursor.execute("SHOW COLUMNS FROM project_members LIKE 'project_role'")
        if not cursor.fetchone():
            try:
                cursor.execute("ALTER TABLE project_members ADD COLUMN project_role VARCHAR(80) NULL")
            except Exception as error:
                if getattr(error, "args", [None])[0] != 1060:
                    raise
        migrate_assignments(cursor)
    _ready = True


def migrate_assignments(cursor):
    """Copy the old per-employee project rows into the new project tables once."""
    cursor.execute("SHOW TABLES LIKE 'project_assignments'")
    if not cursor.fetchone():
        return
    cursor.execute("SELECT COUNT(*) AS total FROM projects")
    if cursor.fetchone()["total"]:
        return
    cursor.execute(
        """
        SELECT a.employee_id, a.project_name, a.start_date, a.end_date, e.department_id
        FROM project_assignments a
        JOIN employees e ON e.id = a.employee_id
        ORDER BY a.id
        """
    )
    for row in cursor.fetchall():
        cursor.execute(
            "INSERT INTO projects (name, start_date, end_date) VALUES (%s, %s, %s)",
            (row["project_name"], row["start_date"], row["end_date"]),
        )
        project_id = cursor.lastrowid
        cursor.execute(
            "INSERT INTO project_members (project_id, employee_id) VALUES (%s, %s)",
            (project_id, row["employee_id"]),
        )
        if row["department_id"]:
            cursor.execute(
                "INSERT INTO project_departments (project_id, department_id) VALUES (%s, %s)",
                (project_id, row["department_id"]),
            )


if __name__ == "__main__":
    ensure_projects()
    print("Projects setup complete")
