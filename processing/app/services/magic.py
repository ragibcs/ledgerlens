from __future__ import annotations

import re
import zipfile
from io import BytesIO
from pathlib import Path

ALLOWED_MIMES = {
    "application/pdf",
    "image/jpeg",
    "image/png",
    "image/tiff",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.ms-excel",
    "text/csv",
}


class UnsupportedFileTypeError(ValueError):
    """Raised when magic-byte inspection rejects a file."""


def sanitize_filename(filename: str) -> str:
    base = Path(filename).name
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", base).strip("._")
    return cleaned[:200] or "document"


def detect_mime_from_bytes(data: bytes, filename: str = "") -> str:
    """Strictly inspect magic bytes (never trust file extension alone)."""
    if not data or len(data) < 4:
        raise UnsupportedFileTypeError("File is empty or too small to identify.")

    head = data[:16]

    # PDF: %PDF-
    if head.startswith(b"%PDF-"):
        return "application/pdf"

    # PNG
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"

    # JPEG
    if head.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"

    # TIFF (Little Endian II*\0 or Big Endian MM\0*)
    if head.startswith(b"II*\x00") or head.startswith(b"MM\x00*"):
        return "image/tiff"

    # OLE2 Compound Document (.xls)
    if head.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"):
        return "application/vnd.ms-excel"

    # ZIP container -> verify it's actually an OOXML workbook (.xlsx)
    if head.startswith((b"PK\x03\x04", b"PK\x05\x06", b"PK\x07\x08")):
        try:
            with zipfile.ZipFile(BytesIO(data)) as zf:
                names = set(zf.namelist())
                if any(n.startswith("xl/") for n in names) or "[Content_Types].xml" in names:
                    return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        except zipfile.BadZipFile as exc:
            raise UnsupportedFileTypeError("Corrupted ZIP/XLSX archive.") from exc
        raise UnsupportedFileTypeError("ZIP archive is not a valid XLSX workbook.")

    # CSV: must be valid UTF-8/latin1 printable text with structured delimiters/newlines
    # Reject binary payloads containing NUL bytes
    if b"\x00" not in data[:4096]:
        try:
            sample = data[:4096].decode("utf-8")
        except UnicodeDecodeError:
            try:
                sample = data[:4096].decode("latin-1")
            except UnicodeDecodeError as exc:
                raise UnsupportedFileTypeError("Unrecognized binary file format.") from exc
        lines = [ln for ln in sample.splitlines() if ln.strip()]
        stripped_head = sample.lstrip().lower()
        # Reject HTML/SVG/XML/JS markup disguised as CSV (LL-S05)
        if stripped_head.startswith(("<!doctype", "<html", "<svg", "<script", "<?xml")):
            raise UnsupportedFileTypeError("Markup/script content is not a valid CSV file.")
        if lines and ("," in lines[0] or ";" in lines[0] or "\t" in lines[0]):
            return "text/csv"

    raise UnsupportedFileTypeError(
        f"Unsupported or mismatched file format (filename={sanitize_filename(filename)})."
    )
