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
    "skip_line_manager_id": "INT NULL",
    "skip_line_manager": "VARCHAR(120) NULL",
    "hr_contact_id": "INT NULL",
    "record_version": "INT NOT NULL DEFAULT 1",
    "has_past_experience": "TINYINT(1) NULL",
    "first_name": "VARCHAR(60) NULL",
    "middle_name": "VARCHAR(60) NULL",
    "last_name": "VARCHAR(60) NULL",
    "mother_name": "VARCHAR(120) NULL",
    "language": "VARCHAR(80) NULL",
    "emergency_contact_name": "VARCHAR(120) NULL",
    "emergency_contact_relation": "VARCHAR(80) NULL",
    "gender": "VARCHAR(20) NULL",
    "birth_country": "VARCHAR(80) NULL",
    "birth_state": "VARCHAR(80) NULL",
    "birth_city": "VARCHAR(80) NULL",
    "blood_group": "VARCHAR(10) NULL",
    "reservation_category": "VARCHAR(40) NULL",
    "marital_status": "VARCHAR(40) NULL",
    "religion": "VARCHAR(80) NULL",
    "nationality": "VARCHAR(80) NULL",
    "job_role": "VARCHAR(80) NULL",
    "next_annual_appraisal": "DATE NULL",
    "next_feedback_appraisal": "DATE NULL",
    "total_exp_years": "DECIMAL(5, 2) NULL",
    "relevant_exp_years": "DECIMAL(5, 2) NULL",
    "public_url_access": "VARCHAR(10) NULL",
    "pf_account": "VARCHAR(40) NULL",
    "pan_number": "VARCHAR(20) NULL",
    "uan_number": "VARCHAR(20) NULL",
}

PREVIOUS_EMPLOYMENT_TABLE = """
    CREATE TABLE IF NOT EXISTS previous_employment (
      employee_id INT PRIMARY KEY,
      company_name VARCHAR(160) NOT NULL,
      prev_employee_code VARCHAR(40) NULL,
      designation VARCHAR(120) NOT NULL,
      department VARCHAR(120) NULL,
      employment_type VARCHAR(20) NULL,
      joining_date DATE NOT NULL,
      last_working_date DATE NOT NULL,
      experience_months INT NULL,
      last_drawn_ctc DECIMAL(14, 2) NOT NULL,
      reason_for_leaving VARCHAR(500) NOT NULL,
      employer_address VARCHAR(255) NULL,
      CONSTRAINT fk_previous_employment_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
    )
    """

PREVIOUS_COLUMNS = {
    "prev_employee_code": "VARCHAR(40) NULL",
    "employer_address": "VARCHAR(255) NULL",
}

EDUCATION_TABLE = """
    CREATE TABLE IF NOT EXISTS employee_education (
      employee_id INT PRIMARY KEY,
      twelfth_board VARCHAR(120) NULL,
      twelfth_percentage VARCHAR(20) NULL,
      graduation_degree VARCHAR(120) NULL,
      graduation_college VARCHAR(160) NULL,
      graduation_score VARCHAR(20) NULL,
      pg_degree VARCHAR(120) NULL,
      pg_college VARCHAR(160) NULL,
      pg_score VARCHAR(20) NULL,
      CONSTRAINT fk_employee_education_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
    )
    """

BANK_TABLE = """
    CREATE TABLE IF NOT EXISTS employee_bank_details (
      employee_id INT PRIMARY KEY,
      account_holder VARCHAR(120) NULL,
      bank_name VARCHAR(120) NULL,
      account_number VARCHAR(40) NULL,
      ifsc_code VARCHAR(20) NULL,
      branch_name VARCHAR(120) NULL,
      account_type VARCHAR(20) NULL,
      CONSTRAINT fk_employee_bank_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
    )
    """

# Starting values only. The forms read these lists from MySQL.
OPTIONS = {
    "level": ["I", "II", "III", "IV"],
    "work_location": ["Gurugram", "Noida", "Bengaluru"],
    "work_mode": ["Office", "Hybrid", "Remote"],
    "status": ["Active", "Probation", "Inactive", "Exited"],
    "employment_type": ["Full-time", "Contract", "Intern"],
    "shift": ["General (09:00 - 18:00)"],
    "gender": ["Male", "Female", "Other"],
    "blood_group": ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"],
    "reservation_category": ["General", "OBC", "SC", "ST", "Other"],
    "marital_status": ["Single", "Married", "Other"],
    "public_url_access": ["Yes", "No"],
    "account_type": ["Savings", "Current"],
}

TABLES = [
    PREVIOUS_EMPLOYMENT_TABLE,
    EDUCATION_TABLE,
    BANK_TABLE,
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


def add_column(cursor, table, column, definition):
    cursor.execute(f"SHOW COLUMNS FROM {table} LIKE %s", (column,))
    if cursor.fetchone():
        return
    try:
        cursor.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")
    except Exception as error:
        if getattr(error, "args", [None])[0] != 1060:
            raise


def ensure_employee_details():
    with db_cursor(commit=True) as cursor:
        for column, definition in NEW_COLUMNS.items():
            add_column(cursor, "employees", column, definition)
        for statement in TABLES:
            cursor.execute(statement)
        for column, definition in PREVIOUS_COLUMNS.items():
            add_column(cursor, "previous_employment", column, definition)
        cursor.execute("ALTER TABLE previous_employment MODIFY department VARCHAR(120) NULL")
        cursor.execute("ALTER TABLE previous_employment MODIFY employment_type VARCHAR(20) NULL")
        cursor.execute("ALTER TABLE previous_employment MODIFY experience_months INT NULL")
        cursor.execute(
            """
            UPDATE employees
            SET first_name = SUBSTRING_INDEX(full_name, ' ', 1),
                last_name = IF(full_name LIKE '% %', SUBSTRING_INDEX(full_name, ' ', -1), NULL),
                middle_name = IF(
                  full_name LIKE '% % %',
                  TRIM(SUBSTRING(full_name, LENGTH(SUBSTRING_INDEX(full_name, ' ', 1)) + 2,
                    LENGTH(full_name) - LENGTH(SUBSTRING_INDEX(full_name, ' ', 1))
                    - LENGTH(SUBSTRING_INDEX(full_name, ' ', -1)) - 2)),
                  NULL
                )
            WHERE first_name IS NULL AND full_name IS NOT NULL
            """
        )
        for list_key, values in OPTIONS.items():
            for order, value in enumerate(values, start=1):
                cursor.execute("INSERT IGNORE INTO form_options VALUES (%s, %s, %s)", (list_key, value, order))


if __name__ == "__main__":
    ensure_employee_details()
    with db_cursor(commit=True) as cursor:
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
