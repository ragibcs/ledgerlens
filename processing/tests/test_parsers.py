from __future__ import annotations

from io import BytesIO

import fitz
import pandas as pd
import pytest
from PIL import Image

from app.services.magic import UnsupportedFileTypeError, detect_mime_from_bytes, sanitize_filename
from app.services.parsers import DocumentParseError, _sanitize_pg_text, parse_document_bytes


def _make_pdf_bytes(pages_text: list[str]) -> bytes:
    doc = fitz.open()
    for txt in pages_text:
        page = doc.new_page()
        page.insert_text((50, 72), txt, fontsize=12)
    buf = doc.tobytes()
    doc.close()
    return buf


def test_sanitize_filename() -> None:
    assert sanitize_filename("../../etc/passwd;rm -rf.pdf") == "passwd_rm_-rf.pdf"
    assert sanitize_filename("Atlas Freight INV-2291.pdf") == "Atlas_Freight_INV-2291.pdf"


def test_parse_digital_pdf() -> None:
    pdf = _make_pdf_bytes(
        [
            "ATLAS FREIGHT LTD\nINVOICE\nNo. INV-2291\nDate 14 Nov 2026\n"
            "Bill To\nNorthwind Traders\nSubtotal 4490.00\nVAT 5% 224.50\nTotal due (USD) 4714.50"
        ]
    )
    res = parse_document_bytes(pdf, filename="invoice.pdf")
    assert res.detected_mime == "application/pdf"
    assert res.source_type == "pdf_digital"
    assert res.page_count == 1
    assert res.ocr_used is False
    assert "INV-2291" in res.pages[0].text


def test_parse_csv_and_xlsx() -> None:
    csv_bytes = b"invoice_number,supplier,total,currency\nINV-1001,Acme Corp,1250.50,USD\n"
    csv_res = parse_document_bytes(csv_bytes, filename="ledger.csv")
    assert csv_res.source_type == "csv"
    assert len(csv_res.spreadsheet_rows) == 1
    assert csv_res.spreadsheet_rows[0]["invoice_number"] == "INV-1001"

    buf = BytesIO()
    with pd.ExcelWriter(buf, engine="openpyxl") as writer:
        pd.DataFrame([{"invoice_number": "INV-2001", "total": "999.99"}]).to_excel(
            writer, sheet_name="Q4", index=False
        )
        pd.DataFrame([{"invoice_number": "INV-2002", "total": "500.00"}]).to_excel(
            writer, sheet_name="Q1", index=False
        )
    xlsx_res = parse_document_bytes(buf.getvalue(), filename="invoices.xlsx")
    assert xlsx_res.source_type == "xlsx"
    assert xlsx_res.page_count == 2
    assert len(xlsx_res.spreadsheet_rows) == 2


def test_parse_multiframe_tiff() -> None:
    img1 = Image.new("RGB", (200, 100), color="white")
    img2 = Image.new("RGB", (200, 100), color="white")
    buf = BytesIO()
    img1.save(buf, format="TIFF", save_all=True, append_images=[img2])
    res = parse_document_bytes(buf.getvalue(), filename="scan.tiff")
    assert res.source_type == "tiff"
    assert res.page_count == 2
    assert res.ocr_used is True


def test_magic_bytes_rejects_wrong_extension() -> None:
    fake_pdf = b"\x00\x01\x02\x03not really a pdf"
    with pytest.raises(UnsupportedFileTypeError):
        detect_mime_from_bytes(fake_pdf, filename="fake.pdf")


def test_password_protected_pdf_fails_cleanly() -> None:
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((50, 72), "Secret Invoice")
    encrypted = doc.tobytes(encryption=fitz.PDF_ENCRYPT_AES_256, owner_pw="owner", user_pw="secret")
    doc.close()
    with pytest.raises(DocumentParseError, match="password-protected"):
        parse_document_bytes(encrypted, filename="locked.pdf")


def test_corrupted_pdf_fails_cleanly() -> None:
    corrupted = b"%PDF-1.7\n%%corrupted garbage bytes without xref"
    with pytest.raises(DocumentParseError):
        parse_document_bytes(corrupted, filename="broken.pdf")


def test_sanitize_pg_text_strips_nul_and_control_bytes() -> None:
    raw = "a\ntwo-endpoint filter is\n\x00m\n2\n\x01\n\x00n\n2\n\x01 = m(m - 1)\tOK\r\n"
    cleaned = _sanitize_pg_text(raw)
    assert "\x00" not in cleaned
    assert "\x01" not in cleaned
    assert "two-endpoint filter is" in cleaned
    assert "\tOK\r\n" in cleaned


def test_parse_pdf_strips_nul_bytes_from_text_and_words(monkeypatch: pytest.MonkeyPatch) -> None:
    pdf = _make_pdf_bytes(["Regular digital PDF text long enough to bypass OCR " * 3])
    orig_get_text = fitz.Page.get_text

    def fake_get_text(self: fitz.Page, option: str = "text", *args: object, **kwargs: object):
        if option == "text":
            return "Invoice \x00header\x01 " + ("valid text content " * 5)
        if option == "words":
            return [
                (10.0, 20.0, 50.0, 30.0, "\x00m\x01", 0, 0, 0),
                (60.0, 20.0, 90.0, 30.0, "\x00", 0, 0, 1),
            ]
        return orig_get_text(self, option, *args, **kwargs)

    monkeypatch.setattr(fitz.Page, "get_text", fake_get_text)
    res = parse_document_bytes(pdf, filename="latex_math.pdf")
    assert "\x00" not in res.pages[0].text
    assert "\x01" not in res.pages[0].text
    words = res.pages[0].metadata.get("words", [])
    assert len(words) == 1
    assert words[0]["text"] == "m"
