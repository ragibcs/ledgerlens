from __future__ import annotations

import asyncio
from decimal import Decimal

import numpy as np
from PIL import Image

from app.config import Settings
from app.services.harness import run_extraction_harness
from app.services.ocr import OcrResult, _enhance_contrast_clahe, _quality_score
from app.services.segmenter import classify_text
from app.services.verifier import (
    _money_in_text,
    normalize_date_str,
    normalize_decimal_str,
    normalize_document_text,
)


def test_european_number_grounding_and_normalization() -> None:
    assert normalize_decimal_str("1.234,50") == "1234.5000"
    assert normalize_decimal_str("480,00") == "480.0000"
    assert normalize_decimal_str("1 234,50") == "1234.5000"
    assert _money_in_text("1234.5000", "Gesamtbetrag: 1.234,50 EUR") is True
    assert _money_in_text("9999.0000", "Gesamtbetrag: 1.234,50 EUR") is False


def test_european_dot_dates_and_unicode_normalization() -> None:
    assert normalize_date_str("14.05.2026") == "2026-05-14"
    assert normalize_date_str("2026.05.14") == "2026-05-14"
    assert normalize_document_text("Netto\u00a0–\u200b1.234,50") == "Netto -1.234,50"


def test_multilingual_classifier_recognizes_german_and_receipt() -> None:
    german = "ALPENWERK AG\nRECHNUNG\nDatum: 14.05.2026\nNetto: 1.000,00 EUR\nMwSt 19%: 190,00 EUR\nGesamtbetrag: 1.190,00 EUR"
    cls, conf = classify_text(german)
    assert cls == "invoice"
    assert conf >= 0.8

    receipt = "COFFEE HOUSE RECEIPT\nThank you for your purchase\nSubtotal: 12.00\nTotal: 12.60\nChange Due: 7.40"
    r_cls, r_conf = classify_text(receipt)
    assert r_cls == "receipt"
    assert r_conf >= 0.7


def test_v2_extended_fields_and_discount_math_invariant() -> None:
    text = (
        "NORDIC CLOUD GMBH\n"
        "Supplier Address: 42 Harbor Blvd, Hamburg 20457\n"
        "INVOICE\n"
        "Document ID: INV-9042\n"
        "Issued: 14.05.2026\n"
        "Due Date: 13.06.2026\n"
        "Recipient: Beacon Retail Ltd\n"
        "Billing Address: 18 Market St, London EC2N\n"
        "IBAN: DE89370400440532013000\n\n"
        "- Cloud Compute Cluster: 4 hrs @ 250.00 = 1000.00\n\n"
        "Subtotal: 1,000.00\n"
        "Discount: 100.00\n"
        "VAT 10%: 90.00\n"
        "Balance Payable: 990.00 EUR\n"
    )
    out = asyncio.run(
        run_extraction_harness(
            text=text,
            requested_provider="heuristic",
            requested_model=None,
            settings=Settings(),
        )
    )
    c = out.contract
    assert c.invoice_number.value == "INV-9042"
    assert c.invoice_date.value == "2026-05-14"
    assert c.due_date.value == "2026-06-13"
    assert c.supplier_address.value == "42 Harbor Blvd, Hamburg 20457"
    assert c.customer_address.value == "18 Market St, London EC2N"
    assert c.payment_info.value and "DE89370400440532013000" in c.payment_info.value
    assert Decimal(c.subtotal.value or "0") == Decimal("1000.0000")
    assert Decimal(c.discount.value or "0") == Decimal("100.0000")
    assert Decimal(c.tax.value or "0") == Decimal("90.0000")
    assert Decimal(c.total.value or "0") == Decimal("990.0000")
    assert c.currency.value == "EUR"
    assert len(c.line_items) == 1
    assert out.math_consistent is True


def test_ocr_clahe_and_quality_score_prefers_real_content() -> None:
    img = Image.new("L", (400, 200), color=220)
    arr = np.array(img)
    enhanced = _enhance_contrast_clahe(arr)
    assert enhanced.shape == arr.shape

    short_gibberish = OcrResult(text="ab", confidence=0.99)
    full_page = OcrResult(
        text="ATLAS FREIGHT LTD INVOICE No: INV-2100 Subtotal: 1200.00 Tax: 60.00 Total: 1260.00 USD",
        confidence=0.88,
    )
    assert _quality_score(full_page) > _quality_score(short_gibberish)
