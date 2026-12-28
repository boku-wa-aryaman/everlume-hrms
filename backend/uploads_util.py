"""PDF validation and storage shared by employee and HR uploads."""
import os
import uuid
from pathlib import Path

from werkzeug.utils import secure_filename

UPLOAD_FOLDER = Path(__file__).resolve().parent / os.getenv("UPLOAD_FOLDER", "uploads")
DOCUMENT_FOLDER = UPLOAD_FOLDER / "documents"
MAX_DOCUMENT_BYTES = 10 * 1024 * 1024


def read_pdf(upload):
    """(original_name, data, error). Checks the file without saving it."""
    if not upload or not upload.filename:
        return None, None, "Choose a PDF file."
    original_name = secure_filename(upload.filename)
    if not original_name.lower().endswith(".pdf"):
        return None, None, "Documents must be PDF files."
    data = upload.read()
    if not data.startswith(b"%PDF"):
        return None, None, "Choose a valid PDF file."
    if len(data) > MAX_DOCUMENT_BYTES:
        return None, None, "PDF files must be 10 MB or smaller."
    return original_name, data, None


def store_pdf(original_name, data):
    """Save the bytes under a unique name; returns the path relative to the upload folder."""
    DOCUMENT_FOLDER.mkdir(parents=True, exist_ok=True)
    stored_name = f"{uuid.uuid4().hex}_{original_name}"
    (DOCUMENT_FOLDER / stored_name).write_bytes(data)
    return f"documents/{stored_name}"
