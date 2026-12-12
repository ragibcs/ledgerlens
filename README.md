# Ledgerlight — AI-Powered Document Intelligence System

> **A ledger, lit from the side.**  
> Production-grade invoice ingestion, OCR, multi-LLM structured extraction, exact Decimal validation, audited human review with **Source Pins**, and hybrid keyword + semantic search.

[![License: PolyForm Noncommercial 1.0.0](https://img.shields.io/badge/License-PolyForm%20Noncommercial%201.0.0-16201B.svg)](LICENSE)

---

## Highlights

- **Multi-Format Ingestion**: Digital & scanned PDFs (PyMuPDF + OpenCV deskew/denoise/adaptive-threshold + Tesseract OCR), JPG, PNG, multi-frame TIFF, XLSX, XLS, and CSV — strictly validated by **magic bytes** (never trusting file extensions).
- **Multi-Provider LLM Router**: First-class structured JSON extraction across **Anthropic Claude**, **OpenAI**, **Google Gemini**, **Groq**, any **OpenAI-Compatible** server (**Ollama**, **vLLM**, **OpenRouter**, **Together**, **DeepSeek**, **LM Studio**), and an offline deterministic **Heuristic** fallback — with automatic retry, exponential backoff, and configurable fallback chains.
- **Source-Text Grounding**: Every extracted field returns `{ value, confidence, source }` and is strictly verified against both the verbatim source snippet and the parsed/OCR document text (including line-item grounding and ambiguous-date flagging). Unverified values are nulled and flagged for review.
- **Exact Monetary Arithmetic**: `Decimal` in Python, `decimal.js` in NestJS, and `NUMERIC(18,4)` in PostgreSQL — **never floating-point** for money.
- **11-Rule Validation Engine**: Detects `MISSING_FIELD`, `INVALID_NUMBER`, `LINE_TOTAL_MISMATCH`, `SUBTOTAL_MISMATCH`, `TOTAL_MISMATCH`, `DUPLICATE_INVOICE`, `DUPLICATE_FILE`, `INVALID_DATE`, `INVALID_CURRENCY`, `CROSS_DOC_MISMATCH` (PDF↔PDF and PDF↔Excel/CSV), and `LOW_CONFIDENCE`.
- **Scalable Background Pipeline**: Redis + BullMQ workers with bounded concurrency, page-level fan-out/fan-in (`FlowProducer`) for large PDFs, page-hash caching, live SSE progress events, and full error-preserving job reprocessing.
- **Hybrid Search**: Combines PostgreSQL `tsvector` full-text search with Qdrant dense vector similarity via **Reciprocal Rank Fusion (RRF)**, plus supplier, date range, and `needs_review` filters.
- **Ledgerlight UI (Desktop 1440px & Mobile 390px)**: Built directly from the Ledgerlight design system (`docs/design/system.dc.html`), featuring numbered **Source Pins** that highlight verbatim extracted evidence in `#F6C945` yellow directly on the document.

---

## Architecture

```text
Next.js 15 UI (Desktop 1440 / Mobile 390)
        │  REST + SSE
        ▼
NestJS API Gateway (Validation, Search, Swagger)
        │  enqueue                    │
        ▼                             ▼
Redis 7 (BullMQ Flows)          PostgreSQL 16 (NUMERIC(18,4) + tsvector)
        │                             ▲
        ▼                             │
NestJS BullMQ Workers ────────────────┼──► Qdrant (Vector Search)
        │  Internal HTTP
        ▼
Python FastAPI Processing Service (PyMuPDF · OpenCV · Tesseract · pandas)
        │
        ▼
Multi-Provider LLM Router (Claude · OpenAI · Gemini · Groq · OpenAI-Compatible · Heuristic)
```

See [docs/architecture.md](docs/architecture.md) for Mermaid diagrams and [docs/schema.sql](docs/schema.sql) for the full PostgreSQL DDL.

---

## Multi-Provider LLM Configuration

Copy `.env.example` to `.env` and configure any provider(s) you want. Set `LLM_PROVIDER=auto` to automatically use the first configured provider in `LLM_FALLBACK_ORDER`:

| `LLM_PROVIDER` | Provider | Required Env Vars | Default Model |
|---|---|---|---|
| `anthropic` | Anthropic Claude | `ANTHROPIC_API_KEY` | `claude-3-5-sonnet-latest` |
| `openai` | OpenAI | `OPENAI_API_KEY` | `gpt-4o-mini` |
| `gemini` | Google Gemini | `GEMINI_API_KEY` | `gemini-2.5-flash` |
| `groq` | Groq | `GROQ_API_KEY` | `llama-3.3-70b-versatile` |
| `openai_compatible` | Ollama / vLLM / OpenRouter / Together / DeepSeek | `OPENAI_COMPATIBLE_BASE_URL`, `OPENAI_COMPATIBLE_API_KEY` | `qwen2.5:14b` |
| `heuristic` | Built-in deterministic offline extractor | *(none)* | `ledgerlight-heuristic-v1` |
| `auto` | Fallback chain (`LLM_FALLBACK_ORDER`) | Any of the above | First configured |

You can also override the provider and model per-upload or per-reprocess from the UI or REST API (`provider`, `model`).

---

## Quick Start (Docker Compose)

```bash
cp .env.example .env
# (Optional) Add your ANTHROPIC_API_KEY, GEMINI_API_KEY, GROQ_API_KEY, OPENAI_API_KEY, or Ollama URL in .env
docker compose up --build
```

Services started:
- **Frontend UI**: `http://localhost:3000` (opens straight to the overview — there is no sign-in; light/dark theme toggle in the sidebar)
- **Backend API**: `http://localhost:4000/api/v1`
- **OpenAPI / Swagger Docs**: `http://localhost:4000/api/docs`
- **Python Processing Service**: `http://localhost:8000/docs`
- **Qdrant Dashboard**: `http://localhost:6333/dashboard`

---

## Local Development & Tests

### 1. Python Processing Service
```bash
cd processing
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
pytest -v
ruff check app tests
uvicorn app.main:app --reload --port 8000
```

### 2. NestJS Backend
```bash
cd backend
npm install
npm run build
npm test
npm run start:dev
```

### 3. Next.js Frontend
```bash
cd frontend
npm install
npm run lint
npm run build
npm run dev
```

### 4. Measured Evaluation Benchmark
```bash
processing/.venv/bin/python eval/run_eval.py
```

---

## REST API Summary

All endpoints are prefixed with `/api/v1` and return consistent errors `{ "error": { "code", "message", "details" } }`:

- `POST /documents` — multi-file upload (magic-byte verified), returns `documentId` + `jobId`
- `GET /documents` — paginated list with `status`, `source_type`, `q` filters
- `GET /documents/stats/summary` — dashboard KPI counts & queue health
- `GET /documents/:id` — document metadata, parsed pages, processing history
- `GET /documents/:id/file` — stream original file
- `GET /documents/:id/events` — Server-Sent Events (SSE) live processing progress
- `GET /documents/:id/extraction` — structured fields, line items, validation issues, audit log
- `PATCH /documents/:id/extraction` — manual inline correction (audited in `corrections` + re-validated)
- `POST /documents/:id/approve` — approve document and resolve issues
- `GET /documents/:id/validation` — validation report
- `POST /documents/:id/reprocess` — re-enqueue failed or completed document (with optional LLM provider/model override)
- `GET /search?q=&mode=keyword|semantic|hybrid&supplier=&date_from=&date_to=&needs_review=`
- `GET /jobs`, `GET /jobs/stats`
- `GET /health`, `GET /metrics`

---

## Measured Evaluation Results

Measured inside the `ledgerlens-processing` Docker image (`tesseract 5.5.0`) by running `eval/run_eval.py --provider heuristic` across a **95-document benchmark** (full per-field tables and honest weak spots in [eval/report.md](eval/report.md)):

| Metric | Measured Result |
|---|---|
| Dataset | 95 docs (35 in-template digital PDFs, 15 held-out unseen-layout digital PDFs, 15 scanned/rotated/blurred PNG/JPG/TIFF, 10 error-injected, 10 CSV/XLSX, 5 non-invoices, 5 failure cases) |
| Provider measured (offline Docker run) | `heuristic` (via bounded self-correcting verification harness) |
| OCR engine | `tesseract 5.5.0` (projection-profile deskew + multi-pass grayscale/sharpen/adaptive) |
| Avg / p95 processing time per doc (all 95 docs) | `444.06 ms` / `3415.92 ms` (digital PDFs avg `1.92 ms`; scanned OCR images avg `2801.71 ms`) |
| Pipeline completion rate (valid docs) | `90/90 (100.0%)` |
| Malformed / corrupted failure catch rate | `5/5 (100.0%)` |
| Validation catch rate on injected errors | `10/10 (100.0%)` |
| Non-invoice classifier skip rate | `5/5 (100.0%)` |
| Spreadsheet parse rate (CSV/XLSX) | `10/10 (100.0%)` |
| Scanned image OCR text recovery | `15/15 (100.0%)` |
| Per-field exact match — 35 in-template digital PDFs | `100.0%` across all 8 fields + `35/35` line-item count |
| Per-field exact match — 15 scanned/rotated/blurred images | `33.3%–93.3%` (`currency` 93.3%, `supplier_name` 86.7%, `subtotal` 80.0%, `invoice_date`/`total` 73.3%, `tax` 66.7%, `invoice_number` 46.7%, `customer_name` 33.3%) |
| Per-field exact match — 15 held-out unseen-layout PDFs (`heuristic` only) | `0.0%–100.0%` (`supplier_name`/`currency` 100%, `invoice_date`/`customer_name`/`tax` 33.3%, `invoice_number`/`subtotal`/`total` 0.0%) — configure an LLM provider for unseen vendor formats |

Automated test & live verification suites (freshly executed):
- **Python (`pytest`)**: `52/52` passed, `ruff check` + `ruff format --check` + `mypy` + `pip-audit` clean (`0` vulnerabilities)
- **Backend (`jest` + `supertest`)**: `22` suites, `90/90` passed, ESLint + `tsc` strict build clean (`dist/main.js` + `dist/worker.js`), `npm audit --omit=dev --audit-level=high` `0` vulnerabilities
- **Frontend (`next build` + ESLint `jsx-a11y` + Playwright + `@axe-core/playwright`)**: ESLint (`0` errors, `0` warnings) + `tsc` + production build clean (9/9 routes + middleware), `npm audit --omit=dev --audit-level=high` `0` vulnerabilities, **10/10 Playwright E2E + axe WCAG 2.2 AA tests passed** at Desktop `1440×900` and Mobile `390×844` (including `/documents/:id` and live edit → save → search flow; `0` external font requests)
- **Live Docker Compose Stack Verification**: `6/6` containers `(healthy)`, upload → processing → invalid-date `400` → inline edit + audit → version restore → approval → hybrid/keyword/semantic search, rotated `+4°` PNG OCR, and **300-page PDF via live BullMQ `FlowProducer` fan-out (`2.3s`, `300/300` pages persisted)**; `docker-compose.prod.yml` overlay verified zero host-published data/processing ports

> **Commercial-use notice**: This repository is licensed under **PolyForm Noncommercial 1.0.0** ([LICENSE](LICENSE)), which does not permit commercial company deployment without a separate license from the repository owner.

---

## Documentation & Design

- [Architecture](docs/architecture.md)
- [PostgreSQL Schema](docs/schema.sql)
- [Design System & Artboards](docs/design/README.md)
- [AI Prompts Log](docs/ai-prompts.md)
- [AI-Assisted Development Disclosure](docs/ai-disclosure.md)
- [Measured Evaluation Report](eval/report.md)

---

## License

This project is licensed under the **PolyForm Noncommercial License 1.0.0**. See [LICENSE](LICENSE) for the complete license text.

## Access control (no built-in sign-in)

Ledgerlight has **no application-level authentication**: anyone who can reach the UI or API can upload, edit, approve and delete. All writes are attributed to a single built-in actor (`system@ledgerlight.local`, migration `006_system_user.sql`).
Run it on a trusted network (VPN / private subnet / localhost), or put access control in front of it — for example uncomment the `basic_auth` block in `ops/Caddyfile`, or use your SSO proxy.
