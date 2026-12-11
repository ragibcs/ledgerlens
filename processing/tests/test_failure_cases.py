from __future__ import annotations

from unittest.mock import AsyncMock, patch

import httpx
import pymupdf as fitz
import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

from app.config import Settings
from app.main import app
from app.services.llm_providers import PROVIDERS, extract_with_router
from app.services.ocr import _estimate_skew_angle, _upscale_gray, preprocess_image_for_ocr
from app.services.parsers import _OCR_IMAGE_CACHE, parse_document_bytes

client = TestClient(app)


def test_keyless_ollama_is_configured() -> None:
    cfg = Settings(
        openai_compatible_base_url="http://localhost:11434/v1",
        openai_compatible_api_key="",
    )
    assert PROVIDERS["openai_compatible"].is_configured(cfg) is True


@pytest.mark.asyncio
async def test_auto_mode_passes_model_and_falls_back_on_llm_timeout() -> None:
    cfg = Settings(
        llm_provider="auto",
        llm_model="custom-claude-model",
        anthropic_api_key="sk-test-fake",
        llm_fallback_order="anthropic,heuristic",
    )
    seen_models: list[str | None] = []

    async def fake_timeout(_text: str, _settings: Settings, model: str | None = None):
        seen_models.append(model)
        raise httpx.ReadTimeout("Simulated LLM timeout")

    with patch.object(PROVIDERS["anthropic"], "extract", side_effect=fake_timeout):
        contract, provider_used, _ = await extract_with_router(
            "ATLAS FREIGHT LTD\nINVOICE\nInvoice No: INV-9901\nInvoice Date: 2026-11-14\nSubtotal: 100.00\nTotal: 100.00 USD",
            settings=cfg,
        )

    assert seen_models and seen_models[0] == "custom-claude-model"
    assert provider_used == "heuristic"
    assert contract.invoice_number.value == "INV-9901"


@pytest.mark.asyncio
async def test_llm_invalid_json_falls_back_cleanly() -> None:
    cfg = Settings(
        llm_provider="auto",
        openai_api_key="sk-test-fake",
        llm_fallback_order="openai,heuristic",
    )
    with patch.object(
        PROVIDERS["openai"], "extract", new=AsyncMock(side_effect=ValueError("Invalid JSON"))
    ):
        contract, provider_used, _ = await extract_with_router(
            "ACME CORP\nINVOICE\nInvoice No: INV-4242\nTotal: 550.00 USD",
            settings=cfg,
        )
    assert provider_used == "heuristic"
    assert contract.invoice_number.value == "INV-4242"


def test_inspect_endpoint_counts_pages_fast() -> None:
    doc = fitz.open()
    for i in range(5):
        page = doc.new_page()
        page.insert_text((50, 72), f"Page {i + 1}")
    pdf_bytes = doc.tobytes()
    doc.close()

    resp = client.post("/inspect", files={"file": ("multi.pdf", pdf_bytes, "application/pdf")})
    assert resp.status_code == 200
    assert resp.json()["page_count"] == 5
    assert resp.json()["detected_mime"] == "application/pdf"


def test_ocr_preprocessing_handles_rotated_image() -> None:
    img = Image.new("RGB", (800, 500), color="white")
    draw = ImageDraw.Draw(img)
    for row in range(6):
        draw.text(
            (40, 50 + row * 40),
            f"INVOICE LINE {row + 1}  Container handling  2  600.00  1200.00 USD",
            fill="black",
        )
    rot_pos = img.rotate(4.0, expand=True, fillcolor="white")
    rot_neg = img.rotate(-6.0, expand=True, fillcolor="white")
    ang_pos = _estimate_skew_angle(_upscale_gray(rot_pos))
    ang_neg = _estimate_skew_angle(_upscale_gray(rot_neg))
    # Rotating image +4 deg CCW requires ~-4 deg correction; -6 deg requires ~+6 deg correction
    assert -5.0 <= ang_pos <= -3.0, f"Expected ~-4 deg correction, got {ang_pos}"
    assert 5.0 <= ang_neg <= 7.0, f"Expected ~+6 deg correction, got {ang_neg}"

    processed = preprocess_image_for_ocr(rot_neg)
    assert processed.ndim == 2
    assert processed.shape[0] >= 500


def test_pre_ocr_image_hash_cache_reuses_identical_scanned_pages() -> None:
    _OCR_IMAGE_CACHE.clear()
    doc = fitz.open()
    doc.new_page()
    doc.new_page()
    pdf_bytes = doc.tobytes()
    doc.close()

    with patch("app.services.parsers.run_ocr") as mock_ocr:
        from app.services.ocr import OcrResult

        mock_ocr.return_value = OcrResult(text="Cached scan text", confidence=0.88)
        res = parse_document_bytes(pdf_bytes, filename="dupscan.pdf")
        assert res.page_count == 2
        # Two identical blank scanned pages -> OCR should only run once!
        assert mock_ocr.call_count == 1
