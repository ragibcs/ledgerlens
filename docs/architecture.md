# Ledgerlight — System Architecture

## High-Level Topology

```mermaid
flowchart LR
    UI["Next.js 15 UI<br/>(Desktop 1440 / Mobile 390)"] -->|REST + SSE| API["NestJS API Gateway<br/>(Auth, Validation, Search)"]
    API -->|Enqueue Jobs| Redis[("Redis 7<br/>BullMQ Queues & Flows")]
    API <--> PG[("PostgreSQL 16<br/>NUMERIC(18,4) + tsvector")]
    API <--> Qdrant[("Qdrant<br/>Vector Search")]
    Redis --> Worker["NestJS BullMQ Workers<br/>(Fan-out / Fan-in)"]
    Worker -->|Internal HTTP| Py["Python FastAPI Processing Service<br/>(PyMuPDF, OpenCV, Tesseract, pandas)"]
    Py -->|Structured JSON| LLM["Multi-Provider LLM Router<br/>(Claude · OpenAI · Gemini · Groq · OpenAI-Compatible)"]
    Worker --> Val["Decimal Validation Engine<br/>(Math, Format, Duplicates, Cross-Doc)"]
    Val --> PG
    Worker --> Qdrant
```

## Per-File Processing Pipeline

```mermaid
flowchart TD
    A["1. Ingest<br/>Magic-byte verify · Size limit · SHA-256 · Safe storage"] --> B["2. Route & Parse<br/>Digital PDF (PyMuPDF) · Scanned PDF/Image (OpenCV + Tesseract)<br/>TIFF multi-frame · XLSX/XLS/CSV (pandas/openpyxl/xlrd)"]
    B --> C{"Large PDF?<br/>(> threshold pages)"}
    C -->|Yes| D["BullMQ Flow Fan-Out<br/>Bounded page batches · Page-hash cache · Fan-In"]
    C -->|No| E["Single-Pass Extraction"]
    D --> F["3. Segment & Classify<br/>Split multi-invoice PDFs · Skip non-invoices before LLM"]
    E --> F
    F --> G["4. Multi-LLM Extraction<br/>Strict JSON schema · Null on uncertainty · Source-text verification"]
    G --> H["5. Validation Engine<br/>Exact Decimal math · ISO 4217 · Dates · Duplicates · Cross-doc"]
    H --> I["6. Hybrid Indexing<br/>PostgreSQL tsvector + Qdrant dense embeddings"]
    I --> J["7. Live SSE Push<br/>Progress & status updates to UI"]
```

## Key Engineering Guarantees

1. **Zero Hallucinated Values**: Every extracted field includes `{ value, confidence, source }` and is verified against the actual parsed/OCR source text. Unverified values are penalized or nulled and flagged with `LOW_CONFIDENCE`.
2. **Exact Monetary Arithmetic**: `Decimal` in Python, `decimal.js` in Node.js/NestJS, `NUMERIC(18,4)` in PostgreSQL. Never IEEE 754 floating-point for money.
3. **Resilient Multi-LLM Routing**: Supports Anthropic Claude, OpenAI, Google Gemini, Groq, and any OpenAI-compatible endpoint (Ollama, vLLM, OpenRouter, Together, DeepSeek) with configurable fallback chains, exponential backoff, strict JSON enforcement, and an offline deterministic heuristic extractor for CI and air-gapped environments.
4. **Large-Document Scalability**: Documents exceeding `LARGE_PDF_PAGE_THRESHOLD` fan out into bounded BullMQ child jobs via `FlowProducer`, OCR only pages lacking a digital text layer, cache by page SHA-256 hash, and aggregate results in a parent fan-in job.
5. **Auditability & Reprocessing**: Manual edits write immutable rows to `corrections` (`old_value`, `new_value`, `user_id`, `created_at`). Every stage writes to `processing_events`, and failed or completed documents can be reprocessed cleanly without losing history.
