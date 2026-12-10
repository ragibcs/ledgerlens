from __future__ import annotations

from app.services.llm_providers import EXTRACTION_TOOL_SCHEMA, get_http_client
from app.services.verifier import calibrate_confidence


def test_g03_pooled_http_client_reused_and_schema_complete() -> None:
    c1 = get_http_client()
    c2 = get_http_client()
    assert c1 is c2
    required = set(EXTRACTION_TOOL_SCHEMA["required"])
    assert {
        "invoice_number",
        "invoice_date",
        "supplier_name",
        "total",
        "currency",
        "line_items",
    } <= required


def test_g06_calibrate_confidence_penalizes_ungrounded_low_ocr_and_math_mismatch() -> None:
    assert calibrate_confidence(0.95, grounded=False) == 0.0
    assert calibrate_confidence(0.95, grounded=True, ocr_conf=0.60) < 0.60
    assert calibrate_confidence(0.95, grounded=True, ocr_conf=1.0, math_consistent=False) <= 0.58
    assert calibrate_confidence(0.95, grounded=True, ocr_conf=1.0, math_consistent=True) == 0.95
