"""Career levels, grades and designations. Safe to run again."""
from db import db_cursor

# Grades from the company chart, renamed so A-1 becomes E-1 and the rest follow through E-11.
CAREER = [
    ("I", "E-1", [
        "Office Assistant", "Driver", "Electrician", "Sr. Electrician", "Care Taker",
        "Head Care Taker & Security", "Head Store Keeper",
    ]),
    ("I", "E-2", [
        "Engineer Trainee", "Executive Trainee", "Trainee Technical Support", "Trainee-BA", "Trainee-QC",
    ]),
    ("I", "E-3", [
        "Associate Engineer", "Associate Executive", "Associate BA", "Associate QC",
    ]),
    ("I", "E-4", [
        "Engineer", "Executive", "Technical Writer", "Accountant", "Analyst", "Administrator",
        "Customer Care Executive", "Sales Coordinator", "Web Designer", "Executive-QC",
    ]),
    ("II", "E-5", [
        "Sr. Engineer", "Sr. Executive", "Sr. Technical Writer", "Sr. Analyst",
        "Sr. Technical Support Executive", "Sr. Customer Care Executive", "Sr. Coder",
        "Sr. Web Designer", "Sr. Executive-QC",
    ]),
    ("II", "E-6", [
        "Asst. Manager", "Deputy Manager", "Project Leader", "Lead-Analyst", "Lead-Web Designer",
        "Sr. Project Leader", "Team Leaders", "Technical Lead", "Lead QC", "Sr. Lead QC",
        "Senior Lead Business Analyst", "Procurement Analyst",
    ]),
    ("III", "E-7", [
        "Manager", "Project Manager", "Technical Manager", "Associate Practice Manager",
        "Associate Manager-QC", "Associate Technical Architect", "Practice Manager",
        "Process Managers", "System Architect", "Architect", "Manager QC",
    ]),
    ("III", "E-8", [
        "Sr. Manager", "Sr. Project Manager", "Technical Account Manager", "Service Delivery Leader",
        "Sr. Architect", "Principal Architect", "Sr. Practice Manager", "Principal Practice Manager",
        "Sr. Manager QC", "Principal Manager QC",
    ]),
    ("IV", "E-9", [
        "Assistant General Manager", "General Manager", "Sr. General Manager",
        "Principal Account Manager", "Director-Sales", "Chief Architect", "Practice Head", "Head QC",
    ]),
    ("IV", "E-10", ["Vice President", "Associate Vice President"]),
    ("IV", "E-11", ["CTO & EVP and above"]),
]

# Existing sample records used the old grade codes. Place each person on the new chart once.
SAMPLE_CAREERS = {
    "ELS-0002": ("III", "E-8", "Sr. Manager"),
    "ELS-0009": ("III", "E-7", "Manager"),
    "ELS-0012": ("I", "E-4", "Engineer"),
    "ELS-0018": ("I", "E-4", "Analyst"),
    "ELS-0025": ("I", "E-3", "Associate Engineer"),
    "ELS-0026": ("I", "E-4", "Engineer"),
    "ELS-0031": ("I", "E-4", "Executive"),
    "ELS-0034": ("I", "E-3", "Associate Executive"),
    "ELS-0037": ("III", "E-7", "Manager"),
    "ELS-0038": ("IV", "E-11", "CTO & EVP and above"),
    "ELS-0039": ("I", "E-2", "Executive Trainee"),
}

LEVELS = ["I", "II", "III", "IV"]


def career_rows():
    rows = []
    order = 1
    for level, grade, designations in CAREER:
        for designation in designations:
            rows.append((order, level, grade, designation))
            order += 1
    return rows


def apply_career_setup(cursor):
    cursor.execute("SHOW COLUMNS FROM employees LIKE 'employee_grade'")
    if not cursor.fetchone():
        cursor.execute("ALTER TABLE employees ADD COLUMN employee_grade VARCHAR(10) NULL")
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS career_structure (
          id INT AUTO_INCREMENT PRIMARY KEY,
          sort_order INT NOT NULL,
          career_level VARCHAR(8) NOT NULL,
          grade VARCHAR(10) NOT NULL,
          designation VARCHAR(80) NOT NULL,
          UNIQUE KEY one_designation (grade, designation)
        )
        """
    )
    cursor.execute("DELETE FROM career_structure")
    for sort_order, level, grade, designation in career_rows():
        cursor.execute(
            """
            INSERT INTO career_structure (sort_order, career_level, grade, designation)
            VALUES (%s, %s, %s, %s)
            """,
            (sort_order, level, grade, designation),
        )
    cursor.execute("DELETE FROM form_options WHERE list_key = 'level'")
    for order, level in enumerate(LEVELS, start=1):
        cursor.execute(
            "INSERT INTO form_options (list_key, value, sort_order) VALUES ('level', %s, %s)",
            (level, order),
        )
    for code, (level, grade, designation) in SAMPLE_CAREERS.items():
        cursor.execute(
            """
            UPDATE employees
            SET employee_level = %s, employee_grade = %s, designation = %s
            WHERE employee_code = %s AND employee_grade IS NULL
            """,
            (level, grade, designation, code),
        )
    # Keep each saved grade on the level shown in the chart.
    cursor.execute(
        """
        UPDATE employees e
        JOIN (
          SELECT grade, MIN(career_level) AS career_level
          FROM career_structure
          GROUP BY grade
        ) c ON c.grade = e.employee_grade
        SET e.employee_level = c.career_level
        WHERE e.employee_grade IS NOT NULL AND e.employee_level <> c.career_level
        """
    )


def load_career(cursor):
    cursor.execute(
        """
        SELECT career_level, grade, designation
        FROM career_structure
        ORDER BY sort_order
        """
    )
    grades = []
    by_grade = {}
    for row in cursor.fetchall():
        item = by_grade.get(row["grade"])
        if item is None:
            item = {"level": row["career_level"], "grade": row["grade"], "designations": []}
            by_grade[row["grade"]] = item
            grades.append(item)
        item["designations"].append(row["designation"])
    return grades


if __name__ == "__main__":
    with db_cursor(commit=True) as cursor:
        apply_career_setup(cursor)
    print("Career setup complete")
