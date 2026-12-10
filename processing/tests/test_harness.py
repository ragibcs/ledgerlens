from __future__ import annotations

import pytest

from app.config import Settings
from app.schemas import ExtractedField, ExtractionContract
from app.services.harness import (
    check_deterministic_invariants,
    reconcile_grounded_missing_totals,
    run_extraction_harness,
)


def test_deterministic_invariants_detects_math_mismatch_and_missing_fields() -> None:
    bad = ExtractionContract(
        invoice_number=ExtractedField(value="INV-1", confidence=0.95, source="INV-1"),
        invoice_date=ExtractedField(value="2026-11-14", confidence=0.95, source="2026-11-14"),
        supplier_name=ExtractedField(value="Acme", confidence=0.95, source="Acme"),
        subtotal=ExtractedField(value="1000.0000", confidence=0.95, source="1000.00"),
        tax=ExtractedField(value="50.0000", confidence=0.95, source="50.00"),
        total=ExtractedField(value="1200.0000", confidence=0.95, source="1200.00"),
        currency=ExtractedField(value="USD", confidence=0.95, source="USD"),
    )
    errors, math_ok = check_deterministic_invariants(bad)
    assert math_ok is False
    assert any("TOTAL_MISMATCH" in e for e in errors)


def test_grounded_reconciliation_recovers_only_verbatim_values_and_never_invents() -> None:
    text_with_subtotal = "INVOICE INV-10\nNet: 950.00\nVAT: 50.00\nTotal: 1,000.00 USD"
    c1 = ExtractionContract(
        tax=ExtractedField(value="50.0000", confidence=0.9, source="50.00"),
        total=ExtractedField(value="1000.0000", confidence=0.95, source="1,000.00"),
    )
    recovered = reconcile_grounded_missing_totals(c1, text_with_subtotal)
    assert c1.subtotal.value == "950.0000"
    assert len(recovered) == 1

    # When 950.00 is NOT in source_text, harness MUST NOT invent it
    text_without_subtotal = "INVOICE INV-10\nVAT: 50.00\nTotal: 1,000.00 USD"
    c2 = ExtractionContract(
        tax=ExtractedField(value="50.0000", confidence=0.9, source="50.00"),
        total=ExtractedField(value="1000.0000", confidence=0.95, source="1,000.00"),
    )
    recovered2 = reconcile_grounded_missing_totals(c2, text_without_subtotal)
    assert c2.subtotal.value is None
    assert recovered2 == []


@pytest.mark.asyncio
async def test_bounded_self_correction_loop_fixes_mismatch_on_attempt_2(monkeypatch) -> None:
    doc_text = (
        "Atlas Freight Ltd\nInvoice No: INV-505\nDate: 2026-11-14\n"
        "Subtotal: 1,000.00\nVAT: 50.00\nTotal: 1,050.00 USD"
    )
    calls: list[str] = []

    async def fake_router(text: str, requested_provider=None, requested_model=None, settings=None):
        calls.append(text)
        if len(calls) == 1:
            # Attempt 1: wrong total (1000 instead of 1050) -> triggers TOTAL_MISMATCH
            return (
                ExtractionContract(
                    invoice_number=ExtractedField(
                        value="INV-505", confidence=0.95, source="INV-505"
                    ),
                    invoice_date=ExtractedField(
                        value="2026-11-14", confidence=0.95, source="2026-11-14"
                    ),
                    supplier_name=ExtractedField(
                        value="Atlas Freight Ltd", confidence=0.95, source="Atlas Freight Ltd"
                    ),
                    subtotal=ExtractedField(value="1000.00", confidence=0.95, source="1,000.00"),
                    tax=ExtractedField(value="50.00", confidence=0.95, source="50.00"),
                    total=ExtractedField(value="1000.00", confidence=0.95, source="1,000.00"),
                    currency=ExtractedField(value="USD", confidence=0.95, source="USD"),
                ),
                "anthropic",
                "claude-test",
            )
        # Attempt 2: receives verifier feedback and fixes total to 1050.00
        assert "TOTAL_MISMATCH" in text
        return (
            ExtractionContract(
                invoice_number=ExtractedField(value="INV-505", confidence=0.96, source="INV-505"),
                invoice_date=ExtractedField(
                    value="2026-11-14", confidence=0.96, source="2026-11-14"
                ),
                supplier_name=ExtractedField(
                    value="Atlas Freight Ltd", confidence=0.96, source="Atlas Freight Ltd"
                ),
                subtotal=ExtractedField(value="1000.00", confidence=0.96, source="1,000.00"),
                tax=ExtractedField(value="50.00", confidence=0.96, source="50.00"),
                total=ExtractedField(value="1050.00", confidence=0.98, source="1,050.00"),
                currency=ExtractedField(value="USD", confidence=0.98, source="USD"),
            ),
            "anthropic",
            "claude-test",
        )

    monkeypatch.setattr("app.services.harness.extract_with_router", fake_router)
    outcome = await run_extraction_harness(
        text=doc_text,
        requested_provider="anthropic",
        requested_model=None,
        settings=Settings(),
        ocr_confidence=0.92,
        max_corrections=1,
    )
    assert outcome.harness_attempts == 2
    assert outcome.math_consistent is True
    assert outcome.contract.total.value == "1050.0000"
    assert any("llm_self_correction" in c for c in outcome.harness_corrections)
    # Confidence calibrated against ocr_confidence=0.92
    assert outcome.contract.total.confidence <= 0.92
