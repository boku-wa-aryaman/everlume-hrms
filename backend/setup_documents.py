from datetime import date
from pathlib import Path
from shutil import copyfile

from db import db_cursor

ROOT = Path(__file__).resolve().parent
UPLOAD_FOLDER = ROOT / "uploads"
DOCUMENT_FOLDER = UPLOAD_FOLDER / "documents"
HANDBOOK_FOLDER = UPLOAD_FOLDER / "handbook"
PLACEHOLDER_PDF = Path(
    r"c:\Users\aryaman\.cursor\projects\f-HRMS\attachments\660a1002-83e7-4ac6-a044-4f9b08c6420b\FiveLectureVibration.pdf"
)

CHAPTERS = [
    (
        "Attendance & working hours",
        "This placeholder chapter covers attendance marking, punch times, and working hours. Replace it when the final handbook is uploaded.",
    ),
    (
        "Leave & holidays",
        "Leave categories and eligibility\nApplication and approval process\nHolidays and leave records\n\nThis placeholder chapter will be replaced by the published handbook text.",
    ),
    (
        "Work from home",
        "This placeholder chapter covers work from home requests and attendance while working remotely.",
    ),
    (
        "Code of conduct",
        "This placeholder chapter covers expected workplace conduct. The final handbook will replace this text.",
    ),
    (
        "Information security",
        "This placeholder chapter covers information security expectations. The final handbook will replace this text.",
    ),
]

SEEDED_DOCUMENTS = [
    {
        "source": "issued",
        "category_key": "employee_letters",
        "category_label": "Employee Letters",
        "document_name": "Appointment_Letter.pdf",
        "description": "Company issued",
        "status": "Issued",
        "hr_comment": None,
        "stored_filename": "appointment_letter.pdf",
    },
    {
        "source": "issued",
        "category_key": "employee_letters",
        "category_label": "Employee Letters",
        "document_name": "Signed_NDA.pdf",
        "description": "Signed agreement",
        "status": "Verified",
        "hr_comment": "The signed NDA was verified.",
        "stored_filename": "signed_nda.pdf",
    },
    {
        "source": "upload",
        "category_key": "identity_address",
        "category_label": "Identity & Address Proof",
        "document_name": "Identity_Proof.pdf",
        "description": "Identity verification",
        "status": "Pending verification",
        "hr_comment": None,
        "stored_filename": "identity_proof.pdf",
    },
    {
        "source": "upload",
        "category_key": "identity_address",
        "category_label": "Identity & Address Proof",
        "document_name": "Address_Proof.pdf",
        "description": "Updated residential address",
        "status": "Rejected",
        "hr_comment": "Please submit a clearer copy. Original version retained.",
        "stored_filename": "address_proof.pdf",
    },
    {
        "source": "issued",
        "category_key": "employee_letters",
        "category_label": "Employee Letters",
        "document_name": "Salary_Revision.pdf",
        "description": "Company issued",
        "status": "Issued",
        "hr_comment": None,
        "stored_filename": "salary_revision.pdf",
    },
]


def create_tables():
    statements = [
        """
        CREATE TABLE IF NOT EXISTS documents (
          id INT AUTO_INCREMENT PRIMARY KEY,
          employee_id INT NOT NULL,
          reference_code VARCHAR(30) NULL UNIQUE,
          source ENUM('issued', 'upload') NOT NULL,
          category_key VARCHAR(60) NOT NULL,
          category_label VARCHAR(80) NOT NULL,
          document_name VARCHAR(180) NOT NULL,
          description VARCHAR(500) NULL,
          status ENUM('Issued', 'Pending verification', 'Verified', 'Rejected') NOT NULL,
          current_version INT NOT NULL DEFAULT 1,
          hr_comment TEXT NULL,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          CONSTRAINT fk_documents_employee
            FOREIGN KEY (employee_id) REFERENCES employees(id)
            ON DELETE CASCADE
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS document_versions (
          id INT AUTO_INCREMENT PRIMARY KEY,
          document_id INT NOT NULL,
          version_number INT NOT NULL,
          original_filename VARCHAR(255) NOT NULL,
          stored_filename VARCHAR(255) NOT NULL,
          file_size INT NULL,
          description VARCHAR(500) NULL,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT fk_document_versions_document
            FOREIGN KEY (document_id) REFERENCES documents(id)
            ON DELETE CASCADE
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS handbook (
          id INT PRIMARY KEY,
          title VARCHAR(180) NOT NULL,
          version_label VARCHAR(40) NOT NULL,
          effective_date DATE NOT NULL,
          stored_filename VARCHAR(255) NOT NULL,
          published TINYINT NOT NULL DEFAULT 1
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS handbook_chapters (
          id INT AUTO_INCREMENT PRIMARY KEY,
          handbook_id INT NOT NULL,
          sort_order INT NOT NULL,
          title VARCHAR(120) NOT NULL,
          body TEXT NOT NULL,
          CONSTRAINT fk_handbook_chapters_handbook
            FOREIGN KEY (handbook_id) REFERENCES handbook(id)
            ON DELETE CASCADE
        )
        """,
    ]
    with db_cursor(commit=True) as cursor:
        for statement in statements:
            cursor.execute(statement)


def seed_files():
    DOCUMENT_FOLDER.mkdir(parents=True, exist_ok=True)
    HANDBOOK_FOLDER.mkdir(parents=True, exist_ok=True)
    if not PLACEHOLDER_PDF.exists():
        raise FileNotFoundError("Placeholder handbook PDF was not found.")
    copyfile(PLACEHOLDER_PDF, HANDBOOK_FOLDER / "employee_handbook.pdf")
    for item in SEEDED_DOCUMENTS:
        copyfile(PLACEHOLDER_PDF, DOCUMENT_FOLDER / item["stored_filename"])


def seed_handbook():
    with db_cursor(commit=True) as cursor:
        cursor.execute("SELECT id FROM handbook WHERE id = 1")
        if cursor.fetchone():
            cursor.execute(
                """
                UPDATE handbook
                SET title=%s, version_label=%s, effective_date=%s, stored_filename=%s, published=1
                WHERE id=1
                """,
                (
                    "Everlume Employee Policy Handbook",
                    "Version 3",
                    date(2026, 7, 1),
                    "employee_handbook.pdf",
                ),
            )
        else:
            cursor.execute(
                """
                INSERT INTO handbook (id, title, version_label, effective_date, stored_filename, published)
                VALUES (1, %s, %s, %s, %s, 1)
                """,
                (
                    "Everlume Employee Policy Handbook",
                    "Version 3",
                    date(2026, 7, 1),
                    "employee_handbook.pdf",
                ),
            )
        cursor.execute("DELETE FROM handbook_chapters WHERE handbook_id = 1")
        for index, (title, body) in enumerate(CHAPTERS, start=1):
            cursor.execute(
                """
                INSERT INTO handbook_chapters (handbook_id, sort_order, title, body)
                VALUES (1, %s, %s, %s)
                """,
                (index, title, body),
            )

 
def seed_documents():
    with db_cursor(commit=True) as cursor:
        cursor.execute("SELECT id FROM employees WHERE official_email=%s", ("aditi.sharma@everlume.example",))
        employee = cursor.fetchone()
        if not employee:
            raise RuntimeError("Demo employee was not found.")
        employee_id = employee["id"]
        cursor.execute("SELECT COUNT(*) AS total FROM documents WHERE employee_id=%s", (employee_id,))
        if cursor.fetchone()["total"]:
            print("Documents already seeded")
            return
        for item in SEEDED_DOCUMENTS:
            cursor.execute(
                """
                INSERT INTO documents (
                  employee_id, source, category_key, category_label, document_name,
                  description, status, current_version, hr_comment
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, 1, %s)
                """,
                (
                    employee_id,
                    item["source"],
                    item["category_key"],
                    item["category_label"],
                    item["document_name"],
                    item["description"],
                    item["status"],
                    item["hr_comment"],
                ),
            )
            document_id = cursor.lastrowid
            reference = f"DOC-{document_id:04d}"
            cursor.execute(
                "UPDATE documents SET reference_code=%s WHERE id=%s",
                (reference, document_id),
            )
            stored_path = DOCUMENT_FOLDER / item["stored_filename"]
            cursor.execute(
                """
                INSERT INTO document_versions (
                  document_id, version_number, original_filename, stored_filename, file_size, description
                ) VALUES (%s, 1, %s, %s, %s, %s)
                """,
                (
                    document_id,
                    item["document_name"],
                    f"documents/{item['stored_filename']}",
                    stored_path.stat().st_size,
                    item["description"],
                ),
            )
        print("Seeded demo documents")


if __name__ == "__main__":
    create_tables()
    seed_files()
    seed_handbook()
    seed_documents()
    print("Documents setup complete")
