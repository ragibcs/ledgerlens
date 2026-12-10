from __future__ import annotations

import pytest

from app.config import Settings
from app.schemas import ExtractedField, ExtractionContract
from app.services.llm_providers import extract_with_router
from app.services.segmenter import classify_text
from app.services.verifier import normalize_decimal_str, verify_and_normalize_extraction

SAMPLE_INVOICE = """
ATLAS FREIGHT LTD
48 Agrabad C/A, Chattogram 4100
INVOICE
No. INV-2291
Date 14 Nov 2026
BILL TO
Northwind Traders
221 Gulshan Ave, Dhaka 1212

Container handling  4  520.00  2,080.00
Customs documentation  1  310.00  310.00
Sea freight Chattogram to Rotterdam  1  2,100.00  2,100.00

Subtotal: 4,490.00
VAT 5%: 224.50
Total due (USD): 4,714.50
"""


def test_decimal_normalization_no_float_drift() -> None:
    assert normalize_decimal_str("4,490.00") == "4490.0000"
    assert normalize_decimal_str("1.234,56") == "1234.5600"
    assert normalize_decimal_str("$0.10") == "0.1000"
    assert normalize_decimal_str("not-a-number") is None


def test_verifier_nulls_hallucinated_values() -> None:
    contract = ExtractionContract(
        invoice_number=ExtractedField(value="INV-2291", confidence=0.95, source="No. INV-2291"),
        supplier_name=ExtractedField(
            value="HALLUCINATED CORP", confidence=0.99, source="HALLUCINATED CORP"
        ),
        total=ExtractedField(value="99999.99", confidence=0.95, source="99999.99"),
        subtotal=ExtractedField(value="4,490.00", confidence=0.95, source="4,490.00"),
    )
    verified, unverified = verify_and_normalize_extraction(contract, SAMPLE_INVOICE)
    assert verified.invoice_number.value == "INV-2291"
    assert verified.subtotal.value == "4490.0000"
    assert verified.supplier_name.value is None
    assert verified.total.value is None
    assert "supplier_name" in unverified
    assert "total" in unverified


def test_classifier_distinguishes_invoice_vs_non_invoice() -> None:
    cls, conf = classify_text(SAMPLE_INVOICE)
    assert cls == "invoice"
    assert conf >= 0.8

    cls2, _ = classify_text(
        "Employee Handbook\nTable of Contents\n1. Office Hours and Privacy Policy"
    )
    assert cls2 == "non_invoice"


@pytest.mark.asyncio
async def test_heuristic_extraction_contract() -> None:
    cfg = Settings(llm_provider="heuristic")
    contract, provider, model = await extract_with_router(SAMPLE_INVOICE, settings=cfg)
    verified, unverified = verify_and_normalize_extraction(contract, SAMPLE_INVOICE)
    assert provider == "heuristic"
    assert model == "ledgerlight-heuristic-v1"
    assert unverified == []
    assert verified.invoice_number.value == "INV-2291"
    assert verified.invoice_date.value == "2026-11-14"
    assert verified.supplier_name.value == "ATLAS FREIGHT LTD"
    assert verified.customer_name.value == "Northwind Traders"
    assert verified.currency.value == "USD"
    assert verified.subtotal.value == "4490.0000"
    assert verified.tax.value == "224.5000"
    assert verified.total.value == "4714.5000"
    assert len(verified.line_items) == 3
