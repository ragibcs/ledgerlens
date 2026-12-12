from __future__ import annotations

import hmac
import logging
import time
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.responses import JSONResponse

from app.config import Settings, get_settings
from app.logging_config import configure_logging
from app.schemas import (
    DocumentSegment,
    EmbedRequest,
    EmbedResponse,
    ExtractionContract,
    ExtractRequest,
    ExtractResponse,
    ParsedPage,
    ParseResponse,
    RuntimeLlmConfig,
    TestProviderRequest,
    TestProviderResponse,
)
from app.services.embeddings import embed_texts
from app.services.harness import run_extraction_harness
from app.services.llm_providers import PROVIDERS, list_provider_statuses
from app.services.magic import UnsupportedFileTypeError
from app.services.parsers import DocumentParseError, inspect_document_bytes, parse_document_bytes
from app.services.segmenter import classify_text, segment_pages

settings = get_settings()
configure_logging(settings.log_level)
logger = logging.getLogger("ledgerlens.processing")

app = FastAPI(
    title="Ledgerlens Processing Service",
    version="2.0.0",
    description="High-performance document parsing, OCR, multi-LLM extraction, grounding verification, and embeddings.",
)


def _apply_runtime_config(base: Settings, rc: RuntimeLlmConfig | None) -> Settings:
    if rc is None:
        return base
    updates = {k: v for k, v in rc.model_dump(exclude_none=True).items() if str(v).strip() != ""}
    if not updates:
        return base
    return base.model_copy(update=updates)


@app.exception_handler(HTTPException)
async def http_exception_handler(_request: Request, exc: HTTPException) -> JSONResponse:
    detail = (
        exc.detail
        if isinstance(exc.detail, dict)
        else {"code": "HTTP_ERROR", "message": str(exc.detail), "details": {}}
    )
    return JSONResponse(status_code=exc.status_code, content={"error": detail})


def require_internal_token(x_internal_token: str | None = Header(default=None)) -> None:
    expected = get_settings().internal_api_token.strip()
    if not expected:
        return
    if not x_internal_token or not hmac.compare_digest(x_internal_token, expected):
        raise HTTPException(
            status_code=401,
            detail={
                "code": "INTERNAL_AUTH_REQUIRED",
                "message": "Invalid or missing X-Internal-Token.",
                "details": {},
            },
        )


@app.get("/health")
async def health(x_internal_token: str | None = Header(default=None)) -> dict[str, Any]:
    expected = settings.internal_api_token.strip()
    if expected and x_internal_token and hmac.compare_digest(x_internal_token, expected):
        return {
            "status": "ok",
            "service": "ledgerlight-processing",
            "providers": list_provider_statuses(settings),
        }
    return {"status": "ok"}


@app.get("/providers", dependencies=[Depends(require_internal_token)])
async def providers() -> dict[str, Any]:
    return {
        "active_provider": settings.llm_provider,
        "fallback_order": settings.fallback_chain(),
        "providers": list_provider_statuses(settings),
    }


@app.post("/inspect", dependencies=[Depends(require_internal_token)])
def inspect_endpoint(file: UploadFile = File(...)) -> dict[str, Any]:
    data = file.file.read()
    try:
        return inspect_document_bytes(data=data, filename=file.filename or "upload")
    except UnsupportedFileTypeError as exc:
        raise HTTPException(
            status_code=400,
            detail={"code": "UNSUPPORTED_FILE_TYPE", "message": str(exc), "details": {}},
        ) from exc
    except DocumentParseError as exc:
        raise HTTPException(
            status_code=422,
            detail={"code": "DOCUMENT_PARSE_ERROR", "message": str(exc), "details": {}},
        ) from exc


def _resolve_safe_upload_path(raw_path: str, upload_dir: str) -> Path:
    base = Path(upload_dir).resolve()
    candidate = Path(raw_path)
    resolved = candidate.resolve() if candidate.is_absolute() else (base / candidate).resolve()
    try:
        resolved.relative_to(base)
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail={
                "code": "INVALID_FILE_PATH",
                "message": "file_path is outside UPLOAD_DIR.",
                "details": {},
            },
        ) from exc
    if not resolved.is_file():
        raise HTTPException(
            status_code=400,
            detail={
                "code": "INVALID_FILE_PATH",
                "message": "file_path does not exist.",
                "details": {},
            },
        )
    return resolved


@app.post("/parse", response_model=ParseResponse, dependencies=[Depends(require_internal_token)])
def parse_endpoint(
    file: UploadFile | None = File(default=None),
    file_path: str | None = Form(default=None),
    filename: str | None = Form(default=None),
    document_id: str | None = Form(default=None),
    job_id: str | None = Form(default=None),
    start_page: int | None = Form(default=None),
    end_page: int | None = Form(default=None),
) -> ParseResponse:
    if file_path:
        safe_path = _resolve_safe_upload_path(file_path, settings.upload_dir)
        data = safe_path.read_bytes()
        resolved_name = filename or safe_path.name
    elif file is not None:
        data = file.file.read()
        resolved_name = filename or file.filename or "upload"
    else:
        raise HTTPException(
            status_code=400,
            detail={
                "code": "MISSING_FILE",
                "message": "Either file or file_path must be provided.",
                "details": {},
            },
        )
    try:
        res = parse_document_bytes(
            data=data,
            filename=resolved_name,
            document_id=document_id,
            start_page=start_page,
            end_page=end_page,
        )
        logger.info(
            "Parsed document",
            extra={
                "document_id": document_id,
                "job_id": job_id,
                "stage": "parse",
                "duration_ms": res.duration_ms,
            },
        )
        return res
    except UnsupportedFileTypeError as exc:
        raise HTTPException(
            status_code=400,
            detail={"code": "UNSUPPORTED_FILE_TYPE", "message": str(exc), "details": {}},
        ) from exc
    except DocumentParseError as exc:
        raise HTTPException(
            status_code=422,
            detail={"code": "DOCUMENT_PARSE_ERROR", "message": str(exc), "details": {}},
        ) from exc


@app.post(
    "/segment", response_model=list[DocumentSegment], dependencies=[Depends(require_internal_token)]
)
async def segment_endpoint(
    pages: list[ParsedPage], is_spreadsheet: bool = False
) -> list[DocumentSegment]:
    return segment_pages(pages, is_spreadsheet=is_spreadsheet)


@app.post(
    "/extract", response_model=ExtractResponse, dependencies=[Depends(require_internal_token)]
)
async def extract_endpoint(req: ExtractRequest) -> ExtractResponse:
    t0 = time.perf_counter()
    doc_class, class_conf = classify_text(req.text)

    if doc_class == "non_invoice" and not req.force_extract:
        duration_ms = int((time.perf_counter() - t0) * 1000)
        return ExtractResponse(
            document_id=req.document_id,
            document_class="non_invoice",
            classification_confidence=round(class_conf, 4),
            provider_used="classifier_skip",
            model_used="deterministic-classifier",
            extraction=ExtractionContract(),
            unverified_fields=[],
            duration_ms=duration_ms,
        )

    effective_settings = _apply_runtime_config(settings, req.runtime_config)
    try:
        outcome = await run_extraction_harness(
            text=req.text,
            requested_provider=req.provider,
            requested_model=req.model,
            settings=effective_settings,
            ocr_confidence=req.ocr_confidence,
        )
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail={"code": "LLM_EXTRACTION_FAILED", "message": str(exc), "details": {}},
        ) from exc

    was_truncated = len(req.text) > 32000 and outcome.provider_used != "heuristic"
    duration_ms = int((time.perf_counter() - t0) * 1000)
    logger.info(
        "Extracted invoice",
        extra={
            "document_id": req.document_id,
            "job_id": req.job_id,
            "stage": "extract",
            "provider": outcome.provider_used,
            "duration_ms": duration_ms,
        },
    )
    return ExtractResponse(
        document_id=req.document_id,
        document_class=doc_class,  # type: ignore[arg-type]
        classification_confidence=round(class_conf, 4),
        provider_used=outcome.provider_used,
        model_used=outcome.model_used,
        extraction=outcome.contract,
        unverified_fields=outcome.unverified_fields,
        harness_attempts=outcome.harness_attempts,
        harness_corrections=outcome.harness_corrections,
        math_consistent=outcome.math_consistent,
        truncated=was_truncated,
        duration_ms=duration_ms,
    )


@app.post("/embed", response_model=EmbedResponse, dependencies=[Depends(require_internal_token)])
async def embed_endpoint(req: EmbedRequest) -> EmbedResponse:
    effective_settings = _apply_runtime_config(settings, req.runtime_config)
    provider, dim, vectors = await embed_texts(
        req.texts, settings=effective_settings, input_type=req.input_type
    )
    return EmbedResponse(provider=provider, dimension=dim, vectors=vectors)


@app.post(
    "/test-provider",
    response_model=TestProviderResponse,
    dependencies=[Depends(require_internal_token)],
)
async def test_provider_endpoint(req: TestProviderRequest) -> TestProviderResponse:
    t0 = time.perf_counter()
    provider_id = req.provider.strip().lower()
    if provider_id not in PROVIDERS:
        return TestProviderResponse(
            ok=False,
            provider=provider_id,
            model=req.model or "",
            latency_ms=int((time.perf_counter() - t0) * 1000),
            message=f"Unsupported provider: {provider_id}",
        )

    effective_settings = _apply_runtime_config(settings, req.runtime_config)
    provider = PROVIDERS[provider_id]
    target_model = (req.model or "").strip() or provider.default_model(effective_settings)

    if not provider.is_configured(effective_settings):
        return TestProviderResponse(
            ok=False,
            provider=provider_id,
            model=target_model,
            latency_ms=int((time.perf_counter() - t0) * 1000),
            message=f"{provider_id} is not configured. Add an API key (or base URL for OpenAI-Compatible) first.",
        )

    sample = (
        "ACME LOGISTICS LTD\nINVOICE\nInvoice No: TEST-1001\nInvoice Date: 2026-12-01\n"
        "Bill To: Northwind Corp\nSubtotal: 100.00\nVAT 5%: 5.00\nTotal due (USD): 105.00\n"
    )
    try:
        contract, used_model = await provider.extract(
            sample, effective_settings, model=target_model
        )
        latency_ms = int((time.perf_counter() - t0) * 1000)
        inv = contract.invoice_number.value or "parsed"
        return TestProviderResponse(
            ok=True,
            provider=provider_id,
            model=used_model,
            latency_ms=latency_ms,
            message=f"Connected to {provider_id} ({used_model}) in {latency_ms}ms · extracted {inv}.",
        )
    except Exception as exc:
        latency_ms = int((time.perf_counter() - t0) * 1000)
        return TestProviderResponse(
            ok=False,
            provider=provider_id,
            model=target_model,
            latency_ms=latency_ms,
            message=f"Connection failed: {str(exc)[:240]}",
        )
