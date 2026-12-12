# Ledgerlens — AI-Powered Document Intelligence System

> **A ledger, in sharp focus.**  
> Production-grade invoice ingestion, projection-profile OCR, multi-LLM structured extraction with in-app encrypted API key management, exact Decimal validation, audited human review with **Source Pins**, Light & Dark themes, and hybrid keyword + semantic search.

[![GitHub Repo](https://img.shields.io/badge/GitHub-ragibcs%2Fledgerlenslens-101A16?logo=github)](https://github.com/ragibcs/ledgerlenslens)
[![License: PolyForm Noncommercial 1.0.0](https://img.shields.io/badge/License-PolyForm%20Noncommercial%201.0.0-16201B.svg)](LICENSE)

If you find **Ledgerlens** useful, please consider giving it a ⭐ on [GitHub](https://github.com/ragibcs/ledgerlenslens)!

---

## Highlights

- **First-Run Setup Wizard & In-App Settings (`/settings`)**: On first open, choose your preferred LLM extraction provider (`Google Gemini`, `OpenAI`, `Anthropic Claude`, `Groq`, `OpenAI-Compatible / Ollama / OpenRouter / vLLM`, or `Offline Heuristic`) and optionally enter credentials — or skip directly into offline mode. Update keys, default models, fallback priority, and search embeddings anytime in `/settings` with live **Test connection** checks and **AES-256-GCM encryption at rest** (zero container restarts).
- **Multi-Format Ingestion & Deskewed OCR**: Digital & scanned PDFs (PyMuPDF + OpenCV projection-profile deskew + multi-pass Tesseract 5.5.0 OCR), JPG, PNG, multi-frame TIFF, XLSX, XLS, and CSV — strictly validated by **magic bytes**.
- **Bounded Self-Correcting Extraction Harness**: Every extracted field returns `{ value, confidence, source }` and is strictly verified against verbatim source text (never inventing values). Arithmetic invariants and grounded reconciliation run in exact `Decimal` precision.
- **11-Rule Exact-Decimal Validation Engine**: `Decimal` in Python, `decimal.js` in NestJS, and `NUMERIC(18,4)` in PostgreSQL — detecting `MISSING_FIELD`, `INVALID_NUMBER`, `LINE_TOTAL_MISMATCH`, `SUBTOTAL_MISMATCH`, `TOTAL_MISMATCH`, `DUPLICATE_INVOICE`, `DUPLICATE_FILE`, `INVALID_DATE`, `INVALID_CURRENCY`, `CROSS_DOC_MISMATCH` (PDF↔PDF and PDF↔Excel/CSV with side-by-side comparison), and `LOW_CONFIDENCE`.
- **Scalable Background Pipeline**: Redis + BullMQ workers with `FlowProducer` parallel page-batch fan-out/fan-in for large PDFs (300+ pages), page-level resume, live SSE progress events, and error-preserving reprocessing.
- **Hybrid Search**: PostgreSQL `tsvector` full-text search combined with Qdrant vector similarity via **Reciprocal Rank Fusion (RRF)**, plus supplier, date range, and `needs_review` filters.
- **Accessible Light & Dark Editorial UI**: Responsive Desktop (`1440px`) and Mobile (`390px`) interface with Light / Dark / System themes, numbered **Source Pins**, unsaved-change protection, version restore, one-click **CSV/JSON Export**, and **Bulk Approve** — verified to **0 serious/critical WCAG 2.2 AA violations** in both themes.

---

## Architecture

```text
Next.js 15 UI (Desktop 1440 / Mobile 390 · Light & Dark Themes · /settings)
        │  Same-origin /api/v1 REST + SSE
        ▼
NestJS API Gateway (Documents, Validation, Search, Encrypted Settings, Swagger)
        │  enqueue                    │
        ▼                             ▼
Redis 7 (BullMQ Flows)          PostgreSQL 16 (NUMERIC(18,4) + tsvector + app_settings)
        │                             ▲
        ▼                             │
NestJS BullMQ Workers ────────────────┼──► Qdrant (Vector Search)
        │  Internal HTTP (X-Internal-Token)
        ▼
Python FastAPI Processing Service (PyMuPDF · OpenCV Deskew · Tesseract 5.5 · pandas)
        │
        ▼
Multi-Provider LLM Router & Bounded Verification Harness
(Claude · OpenAI · Gemini · Groq · OpenAI-Compatible / Ollama · Offline Heuristic)
```

See [docs/architecture.md](docs/architecture.md) for diagrams and [docs/schema.sql](docs/schema.sql) for the PostgreSQL schema.

---

## Quick Start (Docker Compose)

```bash
git clone https://github.com/ragibcs/ledgerlenslens.git
cd ledgerlenslens
cp .env.example .env
docker compose up --build -d
```

Open **`http://localhost:3000`**:
1. The first-run welcome wizard lets you choose an LLM provider and paste your API key (encrypted with AES-256-GCM), or click **Skip for now** to run immediately with the offline heuristic engine.
2. Manage keys, models, fallback order, and test provider connectivity anytime at **`http://localhost:3000/settings`**.

Local service endpoints:
- **Web UI**: `http://localhost:3000`
- **Backend REST API**: `http://localhost:4000/api/v1`
- **Swagger / OpenAPI Docs**: `http://localhost:4000/api/docs`
- **Python Processing Service**: `http://localhost:8000/docs`
- **Qdrant Dashboard**: `http://localhost:6333/dashboard`

### Production Deployment

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
```

The production overlay removes all host-published ports from Postgres, Redis, Qdrant, Processing, Backend, Worker, and Frontend, exposing only the Caddy TLS reverse proxy (`80`/`443`). Because Ledgerlens ships without built-in sign-in for streamlined single-workspace use, deploy behind a VPN/private network or enable `basic_auth` / SSO in [ops/Caddyfile](ops/Caddyfile) (see [SECURITY.md](SECURITY.md) and [ops/runbook.md](ops/runbook.md)).

---

## Multi-Provider LLM Configuration

You can configure providers either **in the UI at `/settings`** (recommended, zero restart) or via `.env`:

| `LLM_PROVIDER` | Provider | Required Credential | Default Model |
|---|---|---|---|
| `gemini` | Google Gemini | `GEMINI_API_KEY` | `gemini-2.5-flash` |
| `openai` | OpenAI | `OPENAI_API_KEY` | `gpt-4o-mini` |
| `anthropic` | Anthropic Claude | `ANTHROPIC_API_KEY` | `claude-3-5-sonnet-latest` |
| `groq` | Groq | `GROQ_API_KEY` | `llama-3.3-70b-versatile` |
| `openai_compatible` | Ollama / vLLM / OpenRouter / DeepSeek / LM Studio | `OPENAI_COMPATIBLE_BASE_URL` (+ optional key) | `qwen2.5:14b` |
| `heuristic` | Built-in deterministic offline extractor | *(none)* | `ledgerlens-heuristic-v1` |
| `auto` | Fallback chain (`LLM_FALLBACK_ORDER`) | Any of the above | First configured |

---

## REST API Summary

All endpoints are prefixed with `/api/v1` and return consistent error payloads `{ "error": { "code", "message", "details" } }`:

- `GET /settings/llm`, `PUT /settings/llm`, `DELETE /settings/llm/:provider`, `POST /settings/llm/test` — encrypted LLM & embedding settings
- `POST /documents` — multi-file upload (magic-byte verified), returns `documentId` + `jobId`
- `GET /documents`, `GET /documents/stats/summary`, `POST /documents/bulk-approve`, `GET /documents/export?format=csv|json`
- `GET /documents/:id`, `DELETE /documents/:id`, `GET /documents/:id/file`, `GET /documents/:id/events` (SSE)
- `GET /documents/:id/extraction`, `PATCH /documents/:id/extraction`, `GET /documents/:id/extraction/versions`, `POST /documents/:id/extraction/restore/:version`
- `POST /documents/:id/approve`, `POST /documents/:id/reject`, `GET /documents/:id/validation`, `POST /documents/:id/reprocess`
- `GET /search?q=&mode=keyword|semantic|hybrid&supplier=&date_from=&date_to=&needs_review=`
- `GET /jobs`, `GET /jobs/stats`, `GET /jobs/dlq`, `POST /jobs/reprocess-failed`
- `GET /health`, `GET /health/live`, `GET /metrics`

---

## Local Development & Tests

```bash
# 1. Python Processing Service
cd processing
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt -r requirements-dev.txt
ruff check app tests && ruff format --check app tests && mypy app --ignore-missing-imports && pytest -v

# 2. NestJS Backend
cd backend
npm ci && npm run lint && npm test && npm run build

# 3. Next.js Frontend
cd frontend
npm ci && npm run lint && npm run build
npx playwright test --project=desktop-1440 --project=mobile-390
```

---

## Measured Evaluation Results

Measured inside the `processing` Docker image (`tesseract 5.5.0`) by running `eval/run_eval.py --provider heuristic` across a **95-document benchmark** (full tables and honest limitations in [eval/report.md](eval/report.md)):

| Metric | Measured Result |
|---|---|
| Dataset | 95 docs (35 in-template digital PDFs, 15 held-out unseen-layout digital PDFs, 15 scanned/rotated/blurred PNG/JPG/TIFF, 10 error-injected, 10 CSV/XLSX, 5 non-invoices, 5 failure cases) |
| Provider measured (offline Docker run) | `heuristic` (via bounded self-correcting verification harness) |
| OCR engine | `tesseract 5.5.0` (projection-profile deskew + multi-pass grayscale/sharpen/adaptive) |
| Avg / p95 processing time per doc | `444.06 ms` / `3415.92 ms` (digital PDFs avg `1.92 ms`; scanned OCR avg `2801.71 ms`) |
| Pipeline completion rate (valid docs) | `90/90 (100.0%)` |
| Malformed / corrupted failure catch rate | `5/5 (100.0%)` |
| Validation catch rate on injected errors | `10/10 (100.0%)` |
| Non-invoice classifier skip rate | `5/5 (100.0%)` |
| Spreadsheet parse rate (CSV/XLSX) | `10/10 (100.0%)` |
| Scanned image OCR text recovery | `15/15 (100.0%)` |
| Per-field exact match — 35 in-template digital PDFs | `100.0%` across all 8 fields + `35/35` line-item count |
| Per-field exact match — 15 scanned/rotated/blurred images | `33.3%–93.3%` (`currency` 93.3%, `supplier_name` 86.7%, `subtotal` 80.0%, `invoice_date`/`total` 73.3%, `tax` 66.7%, `invoice_number` 46.7%, `customer_name` 33.3%) |
| Per-field exact match — 15 held-out unseen-layout PDFs (`heuristic` only) | `0.0%–100.0%` — configure a real LLM provider in `/settings` for arbitrary real-world vendor layouts |

---

## Documentation

- [Architecture](docs/architecture.md)
- [PostgreSQL Schema](docs/schema.sql)
- [Measured Evaluation Report](eval/report.md)
- [UI/UX Release Checklist](docs/ui-ux-release-checklist.md)
- [Operations Runbook](ops/runbook.md)
- [Security Policy](SECURITY.md)
- [Changelog](CHANGELOG.md)

---

## Contact & Maintainer

- **Author**: Ragib Hasan
- **Email**: [hasan2305101775@diu.edu.bd](mailto:hasan2305101775@diu.edu.bd)
- **Repository**: [https://github.com/ragibcs/ledgerlenslens](https://github.com/ragibcs/ledgerlenslens)

## License

This project is licensed under the **PolyForm Noncommercial License 1.0.0**. See [LICENSE](LICENSE) for full details. For commercial licensing inquiries, contact **hasan2305101775@diu.edu.bd**.
