from __future__ import annotations

import csv
import hashlib
import re
import time
from io import BytesIO
from typing import Any

import pandas as pd
import pymupdf as fitz  # PyMuPDF
from PIL import Image, ImageSequence, UnidentifiedImageError

from app.config import get_settings
from app.schemas import ParsedPage, ParseResponse
from app.services.magic import detect_mime_from_bytes
from app.services.ocr import OcrResult, run_ocr

Image.MAX_IMAGE_PIXELS = 40_000_000  # Block decompression bombs (LL-S05)

# Bounded in-memory pre-OCR page-image hash cache (avoids re-OCRing identical scanned pages)
_OCR_IMAGE_CACHE: dict[str, OcrResult] = {}
_OCR_CACHE_MAX = 2048


class DocumentParseError(ValueError):
    """Raised when a document is corrupted, password-protected, or unreadable."""


_CONTROL_CHAR_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def _sanitize_pg_text(text: str) -> str:
    """Remove NUL (0x00) and non-printable C0 control bytes disallowed by PostgreSQL UTF-8."""
    if not text:
        return ""
    return _CONTROL_CHAR_RE.sub("", text)


def _sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8", errors="ignore")).hexdigest()


def _sha256_bytes(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


def _cached_ocr(
    img: Image.Image, lang: str, key_bytes: bytes | None = None
) -> tuple[OcrResult, str]:
    img_hash = _sha256_bytes(key_bytes if key_bytes is not None else img.tobytes())
    cached = _OCR_IMAGE_CACHE.get(img_hash)
    if cached is not None:
        return cached, img_hash
    res = run_ocr(img, lang=lang)
    if len(_OCR_IMAGE_CACHE) >= _OCR_CACHE_MAX:
        _OCR_IMAGE_CACHE.pop(next(iter(_OCR_IMAGE_CACHE)))
    _OCR_IMAGE_CACHE[img_hash] = res
    return res, img_hash


def inspect_document_bytes(data: bytes, filename: str = "") -> dict[str, Any]:
    """Fast header-only inspection returning mime, page_count, and encryption status without full OCR."""
    mime = detect_mime_from_bytes(data, filename)
    if mime == "application/pdf":
        try:
            doc = fitz.open(stream=data, filetype="pdf")
        except Exception as exc:
            raise DocumentParseError(f"Corrupted or unreadable PDF: {exc}") from exc
        try:
            if doc.is_encrypted:
                raise DocumentParseError("PDF is password-protected and cannot be processed.")
            return {"detected_mime": mime, "page_count": doc.page_count, "encrypted": False}
        finally:
            doc.close()
    return {"detected_mime": mime, "page_count": 1, "encrypted": False}


def parse_pdf(
    data: bytes,
    start_page: int | None = None,
    end_page: int | None = None,
) -> tuple[str, list[ParsedPage], bool, int]:
    """Stream-parse a PDF page by page, running OCR only on pages without a text layer."""
    settings = get_settings()
    try:
        doc = fitz.open(stream=data, filetype="pdf")
    except Exception as exc:
        raise DocumentParseError(f"Corrupted or unreadable PDF: {exc}") from exc

    try:
        if doc.is_encrypted:
            raise DocumentParseError("PDF is password-protected and cannot be processed.")

        total_pages = doc.page_count
        if total_pages == 0:
            raise DocumentParseError("PDF contains zero pages.")

        first = max(1, start_page or 1)
        last = min(total_pages, end_page or total_pages)

        pages: list[ParsedPage] = []
        digital_pages = 0
        scanned_pages = 0

        for pno in range(first, last + 1):
            page = doc.load_page(pno - 1)
            raw_text = _sanitize_pg_text(page.get_text("text") or "").strip()

            if len(raw_text) >= settings.min_digital_text_chars:
                digital_pages += 1
                words = [
                    {
                        "text": _sanitize_pg_text(str(w[4])),
                        "bbox": [
                            round(float(w[0]), 1),
                            round(float(w[1]), 1),
                            round(float(w[2]), 1),
                            round(float(w[3]), 1),
                        ],
                    }
                    for w in (page.get_text("words") or [])[:500]
                    if _sanitize_pg_text(str(w[4]))
                ]
                pages.append(
                    ParsedPage(
                        page_no=pno,
                        page_hash=_sha256_text(raw_text),
                        text=raw_text,
                        ocr_used=False,
                        ocr_confidence=1.0,
                        metadata={
                            "width": page.rect.width,
                            "height": page.rect.height,
                            "words": words,
                        },
                    )
                )
            else:
                # Render only this page into memory for OCR (never whole PDF), with pre-OCR image hash cache
                pix = page.get_pixmap(dpi=settings.ocr_dpi)
                img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
                ocr_res, img_hash = _cached_ocr(
                    img, lang=settings.ocr_language, key_bytes=bytes(pix.samples)
                )
                ocr_clean = _sanitize_pg_text(ocr_res.text)
                combined_text = ocr_clean if len(ocr_clean) > len(raw_text) else raw_text
                scanned_pages += 1
                pages.append(
                    ParsedPage(
                        page_no=pno,
                        page_hash=img_hash,
                        text=combined_text,
                        ocr_used=True,
                        ocr_confidence=ocr_res.confidence,
                        metadata={"width": page.rect.width, "height": page.rect.height},
                    )
                )

        if scanned_pages == 0:
            source_type = "pdf_digital"
        elif digital_pages == 0:
            source_type = "pdf_scanned"
        else:
            source_type = "pdf_mixed"

        return source_type, pages, scanned_pages > 0, total_pages
    finally:
        doc.close()


def parse_image_or_tiff(data: bytes, mime: str) -> tuple[str, list[ParsedPage], bool]:
    """Parse JPEG, PNG, or multi-frame TIFF using OpenCV preprocessing + Tesseract OCR."""
    settings = get_settings()
    try:
        img = Image.open(BytesIO(data))
        img.load()
    except (UnidentifiedImageError, OSError, Exception) as exc:
        raise DocumentParseError(f"Corrupted or unreadable image: {exc}") from exc

    pages: list[ParsedPage] = []
    if mime == "image/tiff":
        for idx, frame in enumerate(ImageSequence.Iterator(img), start=1):
            frame_copy = frame.copy()
            ocr_res, img_hash = _cached_ocr(frame_copy, lang=settings.ocr_language)
            pages.append(
                ParsedPage(
                    page_no=idx,
                    page_hash=img_hash,
                    text=_sanitize_pg_text(ocr_res.text),
                    ocr_used=True,
                    ocr_confidence=ocr_res.confidence,
                    metadata={"width": frame.width, "height": frame.height, "frame": idx},
                )
            )
        return "tiff", pages, True

    ocr_res, img_hash = _cached_ocr(img, lang=settings.ocr_language, key_bytes=data)
    pages.append(
        ParsedPage(
            page_no=1,
            page_hash=img_hash,
            text=_sanitize_pg_text(ocr_res.text),
            ocr_used=True,
            ocr_confidence=ocr_res.confidence,
            metadata={"width": img.width, "height": img.height},
        )
    )
    return "image", pages, True


def _dataframe_to_text(df: pd.DataFrame, sheet_name: str) -> tuple[str, list[dict[str, Any]]]:
    cleaned = df.dropna(how="all").fillna("")
    rows: list[dict[str, Any]] = []
    safe_sheet = _sanitize_pg_text(sheet_name)
    lines: list[str] = [f"Sheet: {safe_sheet}"]
    cols = [_sanitize_pg_text(str(c)).strip() for c in cleaned.columns]
    lines.append(" | ".join(cols))
    for _, row in cleaned.iterrows():
        record = {
            _sanitize_pg_text(str(col)).strip(): _sanitize_pg_text(str(row[col])).strip()
            for col in cleaned.columns
        }
        rows.append(record)
        lines.append(" | ".join(record.values()))
    return "\n".join(lines), rows


MAX_SPREADSHEET_ROWS = 5000


def _detect_csv_delimiter(sample_text: str) -> str:
    try:
        dialect = csv.Sniffer().sniff(sample_text, delimiters=",;\t|")
        return dialect.delimiter
    except csv.Error:
        first = sample_text.splitlines()[0] if sample_text.splitlines() else ""
        for sep in (";", "\t", "|", ","):
            if sep in first:
                return sep
        return ","


def parse_spreadsheet(data: bytes, mime: str) -> tuple[str, list[ParsedPage], list[dict[str, Any]]]:
    """Parse XLSX, XLS, or CSV across all sheets into pages + structured rows (with delimiter sniffing & row cap)."""
    pages: list[ParsedPage] = []
    all_rows: list[dict[str, Any]] = []

    try:
        if mime == "text/csv":
            try:
                sample = data[:8192].decode("utf-8")
                encoding = "utf-8"
            except UnicodeDecodeError:
                sample = data[:8192].decode("latin-1")
                encoding = "latin-1"
            delimiter = _detect_csv_delimiter(sample)
            df = pd.read_csv(
                BytesIO(data),
                dtype=str,
                sep=delimiter,
                encoding=encoding,
                nrows=MAX_SPREADSHEET_ROWS,
            )
            text, rows = _dataframe_to_text(df, "CSV")
            pages.append(
                ParsedPage(
                    page_no=1,
                    page_hash=_sha256_text(text),
                    text=text,
                    ocr_used=False,
                    ocr_confidence=1.0,
                    sheet_name="CSV",
                    metadata={
                        "row_count": len(rows),
                        "columns": list(df.columns),
                        "delimiter": delimiter,
                        "truncated": len(rows) >= MAX_SPREADSHEET_ROWS,
                    },
                )
            )
            return "csv", pages, rows

        engine = "openpyxl" if "spreadsheetml" in mime else "xlrd"
        source_type = "xlsx" if engine == "openpyxl" else "xls"
        excel = pd.ExcelFile(BytesIO(data), engine=engine)
        for idx, sheet_name in enumerate(excel.sheet_names, start=1):
            df = pd.read_excel(excel, sheet_name=sheet_name, dtype=str)
            text, rows = _dataframe_to_text(df, str(sheet_name))
            for r in rows:
                r["_sheet"] = str(sheet_name)
            all_rows.extend(rows)
            pages.append(
                ParsedPage(
                    page_no=idx,
                    page_hash=_sha256_text(text),
                    text=text,
                    ocr_used=False,
                    ocr_confidence=1.0,
                    sheet_name=str(sheet_name),
                    metadata={"row_count": len(rows), "columns": list(df.columns)},
                )
            )
        if not pages:
            raise DocumentParseError("Spreadsheet contains no readable sheets.")
        return source_type, pages, all_rows
    except DocumentParseError:
        raise
    except Exception as exc:
        raise DocumentParseError(f"Corrupted or unreadable spreadsheet: {exc}") from exc


def parse_document_bytes(
    data: bytes,
    filename: str = "",
    document_id: str | None = None,
    start_page: int | None = None,
    end_page: int | None = None,
) -> ParseResponse:
    t0 = time.perf_counter()
    mime = detect_mime_from_bytes(data, filename)

    spreadsheet_rows: list[dict[str, Any]] = []
    if mime == "application/pdf":
        source_type, pages, ocr_used, page_count = parse_pdf(data, start_page, end_page)
    elif mime in ("image/jpeg", "image/png", "image/tiff"):
        source_type, pages, ocr_used = parse_image_or_tiff(data, mime)
        page_count = len(pages)
    elif mime in (
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/vnd.ms-excel",
        "text/csv",
    ):
        source_type, pages, spreadsheet_rows = parse_spreadsheet(data, mime)
        ocr_used = False
        page_count = len(pages)
    else:
        raise DocumentParseError(f"Unsupported MIME type: {mime}")

    duration_ms = int((time.perf_counter() - t0) * 1000)
    return ParseResponse(
        document_id=document_id,
        detected_mime=mime,
        source_type=source_type,  # type: ignore[arg-type]
        page_count=page_count,
        ocr_used=ocr_used,
        pages=pages,
        spreadsheet_rows=spreadsheet_rows,
        duration_ms=duration_ms,
    )
