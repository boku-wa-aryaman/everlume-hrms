"""Resubmission status, review history and versioned policies. Safe to run again."""
import re

from db import db_cursor

STATEMENTS = [
    """
    ALTER TABLE documents MODIFY status
      ENUM('Issued', 'Pending verification', 'Verified', 'Rejected', 'Resubmission requested') NOT NULL
    """,
    """
    CREATE TABLE IF NOT EXISTS document_reviews (
      id INT AUTO_INCREMENT PRIMARY KEY,
      document_id INT NOT NULL,
      version_number INT NOT NULL,
      decision VARCHAR(40) NOT NULL,
      comment VARCHAR(500) NULL,
      reviewed_by INT NOT NULL,
      reviewed_at DATETIME NOT NULL,
      CONSTRAINT fk_reviews_document FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS policies (
      id INT AUTO_INCREMENT PRIMARY KEY,
      title VARCHAR(180) NOT NULL,
      audience_department_id INT NULL,
      version INT NOT NULL,
      effective_date DATE NOT NULL,
      stored_filename VARCHAR(255) NOT NULL,
      original_filename VARCHAR(255) NOT NULL,
      published_by INT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY one_version (title, version),
      CONSTRAINT fk_policies_department FOREIGN KEY (audience_department_id) REFERENCES departments(id)
    )
    """,
]


if __name__ == "__main__":
    with db_cursor(commit=True) as cursor:
        for statement in STATEMENTS:
            cursor.execute(statement)
        # Carry the handbook already on file into the policy list.
        cursor.execute("SELECT * FROM handbook WHERE id = 1 AND published = 1")
        handbook = cursor.fetchone()
        cursor.execute("SELECT COUNT(*) AS total FROM policies")
        if handbook and not cursor.fetchone()["total"]:
            number = re.search(r"\d+", handbook["version_label"])
            cursor.execute(
                """
                INSERT INTO policies (title, version, effective_date, stored_filename, original_filename)
                VALUES (%s, %s, %s, %s, 'Everlume_Employee_Policy_Handbook.pdf')
                """,
                (handbook["title"], int(number.group()) if number else 1, handbook["effective_date"],
                 f"handbook/{handbook['stored_filename']}"),
            )
    print("HR documents setup complete")
