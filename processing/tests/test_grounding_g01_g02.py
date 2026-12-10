from __future__ import annotations

from app.schemas import ExtractedField, ExtractionContract, LineItemContract
from app.services.verifier import is_ambiguous_date, verify_and_normalize_extraction

DOC_TEXT = """
ATLAS FREIGHT LTD
INVOICE INV-77
Date: 14 Nov 2026
Container handling  4  520.00  2,080.00
Subtotal: 2,080.00
VAT: 100.00
Total: 2,180.00 USD
"""


def test_g01_rejects_ungrounded_bogus_currency() -> None:
    contract = ExtractionContract(
        currency=ExtractedField(value="XYZ", confidence=0.95, source="whatever"),
    )
    verified, unverified = verify_and_normalize_extraction(contract, DOC_TEXT)
    assert verified.currency.value is None
    assert "currency" in unverified


def test_g01_rejects_money_when_snippet_does_not_contain_value() -> None:
    contract = ExtractionContract(
        total=ExtractedField(value="100.00", confidence=0.95, source="INVOICE INV-77"),
    )
    verified, unverified = verify_and_normalize_extraction(contract, DOC_TEXT)
    assert verified.total.value is None
    assert "total" in unverified


def test_g01_rejects_single_char_invoice_number() -> None:
    contract = ExtractionContract(
        invoice_number=ExtractedField(value="7", confidence=0.95, source="INV-77"),
    )
    verified, unverified = verify_and_normalize_extraction(contract, DOC_TEXT)
    assert verified.invoice_number.value is None
    assert "invoice_number" in unverified


def test_g01_rejects_hallucinated_line_item() -> None:
    contract = ExtractionContract(
        line_items=[
            LineItemContract(
                description="Container handling",
                quantity="4",
                unit_price="520.00",
                amount="2080.00",
                confidence=0.95,
            ),
            LineItemContract(
                description="Imaginary widget",
                quantity="5",
                unit_price="999.00",
                amount="4995.00",
                confidence=0.99,
            ),
        ]
    )
    verified, unverified = verify_and_normalize_extraction(contract, DOC_TEXT)
    assert len(verified.line_items) == 1
    assert verified.line_items[0].description == "Container handling"
    assert any(f.startswith("line_items[1]") for f in unverified)


def test_g02_flags_ambiguous_numeric_date_03_04_2025() -> None:
    assert is_ambiguous_date("03/04/2025") is True
    assert is_ambiguous_date("2025-03-04") is False
    assert is_ambiguous_date("25/04/2025") is False
    contract = ExtractionContract(
        invoice_date=ExtractedField(value="03/04/2025", confidence=0.95, source="03/04/2025"),
    )
    verified, _ = verify_and_normalize_extraction(
        contract, "INVOICE Date: 03/04/2025 Total: 100.00 USD"
    )
    assert verified.invoice_date.confidence <= 0.5
