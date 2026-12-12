from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field


class ExtractedField(BaseModel):
    value: str | None = None
    confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    source: str | None = None


class LineItemContract(BaseModel):
    description: str | None = None
    quantity: str | None = None
    unit_price: str | None = None
    amount: str | None = None
    confidence: float = Field(default=0.0, ge=0.0, le=1.0)


class ExtractionContract(BaseModel):
    invoice_number: ExtractedField = Field(default_factory=ExtractedField)
    invoice_date: ExtractedField = Field(default_factory=ExtractedField)
    due_date: ExtractedField = Field(default_factory=ExtractedField)
    supplier_name: ExtractedField = Field(default_factory=ExtractedField)
    supplier_address: ExtractedField = Field(default_factory=ExtractedField)
    customer_name: ExtractedField = Field(default_factory=ExtractedField)
    customer_address: ExtractedField = Field(default_factory=ExtractedField)
    subtotal: ExtractedField = Field(default_factory=ExtractedField)
    discount: ExtractedField = Field(default_factory=ExtractedField)
    tax: ExtractedField = Field(default_factory=ExtractedField)
    total: ExtractedField = Field(default_factory=ExtractedField)
    currency: ExtractedField = Field(default_factory=ExtractedField)
    payment_info: ExtractedField = Field(default_factory=ExtractedField)
    line_items: list[LineItemContract] = Field(default_factory=list)


class ParsedPage(BaseModel):
    page_no: int
    page_hash: str
    text: str
    ocr_used: bool = False
    ocr_confidence: float | None = None
    sheet_name: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)


class ParseResponse(BaseModel):
    document_id: str | None = None
    detected_mime: str
    source_type: Literal[
        "pdf_digital",
        "pdf_scanned",
        "pdf_mixed",
        "image",
        "tiff",
        "xlsx",
        "xls",
        "csv",
        "unknown",
    ]
    page_count: int
    ocr_used: bool
    pages: list[ParsedPage]
    spreadsheet_rows: list[dict[str, Any]] = Field(default_factory=list)
    duration_ms: int


class DocumentSegment(BaseModel):
    segment_index: int
    start_page: int
    end_page: int
    document_class: Literal["invoice", "receipt", "spreadsheet", "non_invoice", "unknown"]
    classification_confidence: float
    text: str


class RuntimeLlmConfig(BaseModel):
    llm_provider: str | None = None
    llm_fallback_order: str | None = None
    embedding_provider: str | None = None
    anthropic_api_key: str | None = None
    anthropic_model: str | None = None
    openai_api_key: str | None = None
    openai_model: str | None = None
    gemini_api_key: str | None = None
    gemini_model: str | None = None
    groq_api_key: str | None = None
    groq_model: str | None = None
    openai_compatible_base_url: str | None = None
    openai_compatible_api_key: str | None = None
    openai_compatible_model: str | None = None
    ocr_language: str | None = None


class ExtractRequest(BaseModel):
    document_id: str | None = None
    job_id: str | None = None
    text: str
    provider: str | None = None
    model: str | None = None
    force_extract: bool = False
    ocr_confidence: float = Field(default=1.0, ge=0.0, le=1.0)
    runtime_config: RuntimeLlmConfig | None = None


class ExtractResponse(BaseModel):
    document_id: str | None = None
    document_class: Literal["invoice", "receipt", "spreadsheet", "non_invoice", "unknown"]
    classification_confidence: float
    provider_used: str
    model_used: str
    extraction: ExtractionContract
    unverified_fields: list[str] = Field(default_factory=list)
    harness_attempts: int = 1
    harness_corrections: list[str] = Field(default_factory=list)
    math_consistent: bool = True
    truncated: bool = False
    duration_ms: int


class EmbedRequest(BaseModel):
    texts: list[str]
    document_id: str | None = None
    input_type: Literal["passage", "query"] = "passage"
    runtime_config: RuntimeLlmConfig | None = None


class EmbedResponse(BaseModel):
    provider: str
    dimension: int
    vectors: list[list[float]]


class TestProviderRequest(BaseModel):
    provider: str
    model: str | None = None
    runtime_config: RuntimeLlmConfig | None = None


class TestProviderResponse(BaseModel):
    ok: bool
    provider: str
    model: str
    latency_ms: int
    message: str
