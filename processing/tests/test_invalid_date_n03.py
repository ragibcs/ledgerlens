from __future__ import annotations

import pytest

from app.schemas import ExtractedField, ExtractionContract
from app.services.verifier import normalize_date_str, verify_and_normalize_extraction


@pytest.mark.parametrize(
    "bad_date", ["2026-13-70", "2025-02-30", "0000-00-00", "2025-00-10", "99/99/2025"]
)
def test_n03_normalize_date_rejects_invalid_calendar_dates(bad_date: str) -> None:
    assert normalize_date_str(bad_date) is None


def test_n03_normalize_date_accepts_valid_dates() -> None:
    assert normalize_date_str("2026-11-14") == "2026-11-14"
    assert normalize_date_str("2024-02-29") == "2024-02-29"
    assert normalize_date_str("14 Nov 2026") == "2026-11-14"


@pytest.mark.parametrize("bad_date", ["2026-13-70", "2025-02-30", "0000-00-00"])
def test_n03_verifier_nulls_invalid_date_keeps_source_and_flags_low_confidence(
    bad_date: str,
) -> None:
    text = f"INVOICE INV-4101\nDate: {bad_date}\nTotal: 120.00 USD"
    contract = ExtractionContract(
        invoice_number=ExtractedField(value="INV-4101", confidence=0.95, source="INV-4101"),
        invoice_date=ExtractedField(value=bad_date, confidence=0.92, source=f"Date: {bad_date}"),
        total=ExtractedField(value="120.00", confidence=0.95, source="120.00"),
        currency=ExtractedField(value="USD", confidence=0.95, source="USD"),
    )
    verified, _ = verify_and_normalize_extraction(contract, text)
    assert verified.invoice_date.value is None
    assert verified.invoice_date.source is not None and bad_date in verified.invoice_date.source
    assert verified.invoice_date.confidence <= 0.45
