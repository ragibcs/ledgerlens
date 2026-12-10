from __future__ import annotations

from app.schemas import ParsedPage
from app.services.magic import detect_mime_from_bytes
from app.services.segmenter import classify_text, segment_pages


def test_segmenter_splits_multi_invoice_pdf_and_classifies_types() -> None:
    assert classify_text("") == ("unknown", 0.0)
    assert classify_text("Row1,Row2,Row3,Row4,Row5", is_spreadsheet=True)[0] == "spreadsheet"
    assert classify_text("Invoice No Subtotal Total VAT", is_spreadsheet=True)[0] == "invoice"
    assert classify_text("Store Receipt\nSubtotal 10.00\nTotal 10.00")[0] == "receipt"
    assert classify_text("Employee Handbook\nPrivacy Policy")[0] == "non_invoice"

    assert segment_pages([]) == []

    p1 = ParsedPage(
        page_no=1,
        page_hash="h1",
        text="TAX INVOICE INV-101\nPage 1\nBill To: Beta\nSubtotal: 100.00\nVAT: 5.00\nTotal Due: 105.00 USD",
        ocr_used=False,
    )
    p2 = ParsedPage(
        page_no=2,
        page_hash="h2",
        text="Continuation of line items for INV-101\nItem B 50.00",
        ocr_used=False,
    )
    p3 = ParsedPage(
        page_no=3,
        page_hash="h3",
        text="TAX INVOICE INV-102\nInvoice No: INV-102\nPage 1\nBill To: Gamma\nSubtotal: 200.00\nTotal Due: 200.00 USD",
        ocr_used=False,
    )

    segs = segment_pages([p1, p2, p3], is_spreadsheet=False)
    assert len(segs) == 2
    assert segs[0].start_page == 1 and segs[0].end_page == 2
    assert segs[1].start_page == 3 and segs[1].end_page == 3

    sheet_segs = segment_pages([p1], is_spreadsheet=True)
    assert len(sheet_segs) == 1


def test_magic_detects_supported_formats() -> None:
    assert detect_mime_from_bytes(b"%PDF-1.7\n...", "a.pdf") == "application/pdf"
    assert detect_mime_from_bytes(b"\x89PNG\r\n\x1a\n...", "a.png") == "image/png"
    assert detect_mime_from_bytes(b"\xff\xd8\xff\xe0...", "a.jpg") == "image/jpeg"
    assert detect_mime_from_bytes(b"II*\x00...", "a.tif") == "image/tiff"
    assert detect_mime_from_bytes(b"MM\x00*...", "a.tiff") == "image/tiff"
    assert (
        detect_mime_from_bytes(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1...", "a.xls")
        == "application/vnd.ms-excel"
    )
    assert detect_mime_from_bytes(b"a,b,c\n1,2,3\n", "a.csv") == "text/csv"
