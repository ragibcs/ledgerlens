<div align="center">

# Ledgerlens

### AI-Powered Document Intelligence & Invoice Verification Platform

**A ledger, in sharp focus.**  
Multi-format invoice ingestion, deskewed OCR, multi-LLM structured extraction with AES-256-GCM in-app credential management, 11-rule exact-Decimal validation, interactive **Source Pins**, hybrid vector search, and an Architectural Blueprint Light & Dark glass-neomorph UI.

[![Release](https://img.shields.io/badge/Release-v2.0.0-1D63DC?style=for-the-badge)](https://github.com/ragibcs/ledgerlens/releases)
[![License](https://img.shields.io/badge/License-PolyForm%20Noncommercial%201.0.0-0A1F44?style=for-the-badge)](LICENSE)
[![WCAG 2.2 AA](https://img.shields.io/badge/Accessibility-WCAG%202.2%20AA-057A55?style=for-the-badge)](frontend/e2e/smoke.spec.ts)
[![Docker Ready](https://img.shields.io/badge/Docker-Compose%20Ready-2496ED?style=for-the-badge&logo=docker&logoColor=white)](docker-compose.yml)

[Quick Start](#-quick-start-docker-compose) · [Architecture](#-system-architecture) · [LLM Providers](#-multi-provider-llm-configuration) · [REST API](#-rest-api-reference) · [Benchmarks](#-measured-evaluation-benchmarks) · [License & Legal Notice](#-license--legal-notice)

If you find **Ledgerlens** helpful for research or learning, consider giving it a ⭐ on [**GitHub**](https://github.com/ragibcs/ledgerlens).

</div>

---

## Key Capabilities

| Capability | What Ledgerlens Does |
|---|---|
| **Guided Upload Studio (`/upload`)** | 3-step visual upload flow, animated dropzone, magic-byte file verification, up to **25 files / 200 MB per file**, and real-time Server-Sent Events (SSE) 5-stage worker progress. |
| **In-App Encrypted LLM Settings (`/settings`)** | First-run welcome setup wizard + live Settings page to manage `Gemini`, `OpenAI`, `Anthropic Claude`, `Groq`, `OpenAI-Compatible` (`Ollama`, `vLLM`, `OpenRouter`, `DeepSeek`), or `Offline Heuristic`. Keys are encrypted at rest using **AES-256-GCM** and take effect immediately without restarting containers. |
| **Multi-Format Parsing & Deskewed OCR** | Digital & scanned PDFs (streaming page-batch fan-out/fan-in for 300–1,000+ page documents), PNG, JPG, multi-frame TIFF, XLSX, XLS, and CSV — powered by PyMuPDF, OpenCV projection-profile deskewing, LANCZOS4 upscaling, and Tesseract 5.5.0. |
| **Bounded Self-Correcting Verification Harness** | Every extracted field returns `{ value, confidence, source }` and is strictly verified against verbatim source text to eliminate hallucinations. Arithmetic invariants are checked in exact `Decimal` precision. |
| **11-Rule Exact-Decimal Validation** | Zero IEEE-754 floating-point drift (`Decimal` in Python, `decimal.js` in NestJS, `NUMERIC(18,4)` in PostgreSQL). Flags `MISSING_FIELD`, `INVALID_NUMBER`, `LINE_TOTAL_MISMATCH`, `SUBTOTAL_MISMATCH`, `TOTAL_MISMATCH`, `DUPLICATE_INVOICE`, `DUPLICATE_FILE`, `INVALID_DATE`, `INVALID_CURRENCY`, `CROSS_DOC_MISMATCH` (PDF↔PDF and PDF↔Excel/CSV with side-by-side comparison), and `LOW_CONFIDENCE`. |
| **Audited Human-in-the-Loop Review (`/documents/:id`)** | Numbered interactive **Source Pins**, side-by-side document viewer with zoom/rotate, inline corrections with dirty-state protection, immutable audit log, version history & one-click restore, guarded **Bulk Approve**, and CSV-injection-safe **CSV / JSON Export**. |
| **Hybrid Keyword + Semantic Search (`/search`)** | PostgreSQL `tsvector` full-text search fused with Qdrant vector similarity via **Reciprocal Rank Fusion (RRF)**, plus supplier, date range, and `needs_review` filters. |
| **Blueprint Glass-Neomorph UI (Light & Dark)** | Dual-scale architectural grid canvas, glassmorphic + neomorphic spotlight cards, animated border beams, top route-progress bar, sweeping CSS shimmer skeletons, and **0 serious/critical WCAG 2.2 AA violations** across desktop (`1440px`) and mobile (`390px`). |

---

## System Architecture

```mermaid
flowchart TB
    UI["Next.js 15 Frontend<br/>Blueprint Light/Dark · Glass-Neomorph · /upload · /documents · /search · /settings"]
    API["NestJS 11 API Gateway<br/>Documents · Validation · Search · AES-256-GCM Settings · Swagger"]
    REDIS["Redis 7 + BullMQ<br/>Async Queues · FlowProducer Fan-Out/Fan-In · SSE PubSub"]
    WORKER["NestJS Background Workers<br/>Retry · DLQ · Page-Level Resume"]
    PG["PostgreSQL 16<br/>NUMERIC(18,4) · tsvector · Audit Log · Encrypted app_settings"]
    QDRANT["Qdrant Vector DB<br/>Semantic Chunk Embeddings (RRF)"]
    PY["FastAPI Processing Service<br/>PyMuPDF · OpenCV Deskew · Tesseract 5.5 · pandas"]
    LLM["Multi-Provider LLM Router + Verification Harness<br/>Gemini · OpenAI · Claude · Groq · Ollama/OpenRouter · Offline Heuristic"]

    UI -- "Same-origin /api/v1 REST + SSE" --> API
    API --> REDIS
    API --> PG
    API --> QDRANT
    REDIS --> WORKER
    WORKER --> PG
    WORKER --> QDRANT
    WORKER -- "X-Internal-Token HTTP" --> PY
    PY --> LLM
```

For architectural decisions and database schema details, see [docs/architecture.md](docs/architecture.md), [docs/adr/001-architecture.md](docs/adr/001-architecture.md), and [docs/schema.sql](docs/schema.sql).

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Frontend** | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS, Lucide Icons, Playwright + axe-core |
| **Backend API & Workers** | NestJS 11, TypeScript, BullMQ, ioredis, `decimal.js`, Helmet, Swagger/OpenAPI, Prometheus (`prom-client`), Jest |
| **Document & AI Service** | Python 3.11, FastAPI, PyMuPDF (`fitz`), OpenCV, Tesseract 5.5.0, pandas, Pydantic v2, pytest, Ruff, mypy |
| **Data & Vector Stores** | PostgreSQL 16 (`NUMERIC(18,4)` + `tsvector`), Redis 7, Qdrant v1.12 |
| **Infrastructure & Security** | Docker Compose (non-root `tini` containers with `HEALTHCHECK`), Caddy TLS reverse proxy, AES-256-GCM credential encryption, GitHub Actions CI |

---

## Quick Start (Docker Compose)

### Prerequisites
- [Docker Engine](https://docs.docker.com/get-docker/) & Docker Compose v2+

### 1. Clone and Launch

```bash
git clone https://github.com/ragibcs/ledgerlens.git
cd ledgerlens
cp .env.example .env
docker compose up --build -d
```

### 2. Configure & Use

Open **[http://localhost:3000](http://localhost:3000)**:
1. The **Welcome Setup Wizard** prompts you to select your preferred AI extraction provider and optionally paste an API key (encrypted with `AES-256-GCM`), or click **Skip for now** to run immediately with the built-in offline heuristic engine.
2. Update API keys, custom Base URLs, default models, fallback priority, and run live **Test connection** checks anytime at **[http://localhost:3000/settings](http://localhost:3000/settings)**.

### Local Endpoints

| Service | URL |
|---|---|
| **Web Application** | `http://localhost:3000` |
| **REST API Gateway** | `http://localhost:4000/api/v1` |
| **Swagger / OpenAPI Docs** | `http://localhost:4000/api/docs` |
| **FastAPI Processing Docs** | `http://localhost:8000/docs` |
| **Qdrant Dashboard** | `http://localhost:6333/dashboard` |

### Production Deployment (TLS Reverse Proxy)

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
```

The production overlay removes all direct host ports from internal services (`postgres`, `redis`, `qdrant`, `processing`, `backend`, `worker`, `frontend`) and exposes only the **Caddy TLS reverse proxy** (`80`/`443`). Because Ledgerlens runs as a streamlined authless single-workspace application, deploy behind a private VPN/Tailscale network or enable `basic_auth` / SSO in [ops/Caddyfile](ops/Caddyfile) (see [SECURITY.md](SECURITY.md) and [ops/runbook.md](ops/runbook.md)).

---

## Multi-Provider LLM Configuration

Configure providers directly in **`/settings`** (recommended — encrypted in PostgreSQL, zero restarts) or via `.env`:

| Provider ID | Service | Credential | Default Model |
|---|---|---|---|
| `gemini` | Google Gemini | `GEMINI_API_KEY` | `gemini-2.5-flash` |
| `openai` | OpenAI | `OPENAI_API_KEY` | `gpt-4o-mini` |
| `anthropic` | Anthropic Claude | `ANTHROPIC_API_KEY` | `claude-3-5-sonnet-latest` |
| `groq` | Groq | `GROQ_API_KEY` | `llama-3.3-70b-versatile` |
| `openai_compatible` | Ollama / vLLM / OpenRouter / DeepSeek / LM Studio | `OPENAI_COMPATIBLE_BASE_URL` (+ optional key) | `qwen2.5:14b` |
| `heuristic` | Built-in deterministic offline extractor | *(none)* | `ledgerlens-heuristic-v1` |
| `auto` | Configurable fallback chain (`LLM_FALLBACK_ORDER`) | Any configured provider above | First healthy |

---

## REST API Reference

All routes are served under `/api/v1` with consistent structured error responses `{ "error": { "code", "message", "details" } }`:

| Domain | Endpoints |
|---|---|
| **Auth & RBAC (`AUTH_MODE`)** | `POST /auth/register` · `POST /auth/login` · `POST /auth/refresh` · `POST /auth/logout` · `GET /auth/me` (backward-compatible `AUTH_MODE=optional\|required`, scrypt hashing, httpOnly HMAC cookies, `admin\|reviewer\|viewer` roles) |
| **Settings (Encrypted)** | `GET /settings/llm` · `PUT /settings/llm` · `DELETE /settings/llm/:provider` · `POST /settings/llm/test` (plus `ocrLanguage`, `validationTolerance`, `lowConfidenceThreshold`) |
| **Documents & Export** | `POST /documents` · `GET /documents` · `GET /documents/stats/summary` · `POST /documents/bulk-approve` · `GET /documents/export?format=csv\|json` |
| **Document Detail & SSE** | `GET /documents/:id` · `DELETE /documents/:id` · `GET /documents/:id/file` · `GET /documents/:id/events` |
| **Extraction & Versions** | `GET /documents/:id/extraction` · `PATCH /documents/:id/extraction` · `GET /documents/:id/extraction/versions` · `POST /documents/:id/extraction/restore/:version` |
| **Review & Validation** | `POST /documents/:id/approve` · `POST /documents/:id/reject` · `GET /documents/:id/validation` · `POST /documents/:id/reprocess` |
| **Hybrid Search** | `GET /search?q=&mode=keyword\|semantic\|hybrid&supplier=&date_from=&date_to=&currency=&amount_min=&amount_max=&validation_status=&needs_review=` |
| **Jobs & Observability** | `GET /jobs` · `GET /jobs/stats` · `GET /jobs/dlq` · `POST /jobs/reprocess-failed` · `GET /health` · `GET /health/live` · `GET /metrics` |

---

## Project Structure

```text
ledgerlens/
├── frontend/               # Next.js 15 App Router UI + Playwright/axe E2E tests
├── backend/                # NestJS 11 API Gateway, BullMQ workers, migrations, Jest tests
├── processing/             # FastAPI OCR, parsers, multi-LLM router, verification harness, pytest
├── eval/                   # 95-document benchmark dataset, runner, and measured report
├── ops/                    # Production Caddyfile, Prometheus alerts, operations runbook
├── docs/                   # System architecture, ADR-001, PostgreSQL schema, LLM prompts
├── shared/                 # Shared ISO 4217 currency definitions
├── docker-compose.yml      # Local full-stack orchestration
└── docker-compose.prod.yml # Hardened TLS production overlay
```

---

## Local Development & Verification

```bash
# 1. Python Processing Service (52 pytest tests + Ruff + mypy)
cd processing
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt -r requirements-dev.txt
ruff check app tests && ruff format --check app tests && mypy app --ignore-missing-imports && pytest -v

# 2. NestJS Backend (21 suites / 84 Jest tests + ESLint + TypeScript)
cd backend
npm ci && npm run lint && npm test && npm run build

# 3. Next.js Frontend (ESLint + TypeScript + 16 Playwright E2E & WCAG 2.2 AA axe tests)
cd frontend
npm ci && npm run lint && npm run build
npx playwright test --project=desktop-1440 --project=mobile-390
```

---

## Measured Evaluation Benchmarks (V2.0)

Benchmarked inside the `processing` Docker container (`tesseract 5.5.0`) using `eval/run_eval.py --provider heuristic` across **95 labeled documents** with zero ground-truth label modifications (full F1 tables & audit in [eval/report.md](eval/report.md) and [docs/audit-v2.md](docs/audit-v2.md)):

| Metric | V1.0 Baseline | V2.0 Measured |
|---|---|---|
| **Dataset Scope** | 95 labeled docs (7 categories) | 95 labeled docs (unchanged ground truth) |
| **Pipeline Completion (valid docs)** | `90/90 (100.0%)` | `90/90 (100.0%)` · `0.0%` failure rate |
| **Document Classification Accuracy** | *(unmeasured)* | `79/80 (98.8%)` |
| **35 In-Template Digital PDFs (8 fields)** | `100.0%` exact match | `100.0%` exact match / `100.0%` F1 + `35/35` line items |
| **15 Held-Out Unseen-Layout PDFs (`invoice_number`, `subtotal`, `total`)** | `0.0%` (0/15) | **`100.0%` (15/15, F1 `100.0%`)** |
| **15 Held-Out Unseen-Layout PDFs (`invoice_date`, `customer_name`, `tax`)** | `33.3%` (5/15) | **`100.0%` (15/15, F1 `100.0%`)** |
| **15 Held-Out Line-Item Count Accuracy** | *(unmeasured)* | **`15/15 (100.0%)`** |
| **15 Scanned / Rotated / Blurred Images (OCR recovery & line items)** | `15/15` recovery | `15/15` recovery · `14/15 (93.3%)` line items · `33.3%–93.3%` offline exact match |
| **Malformed / Injected-Error / Non-Invoice / Spreadsheet Catch** | `100.0%` | `100.0%` (`5/5`, `10/10`, `5/5`, `10/10`) |
| **1,000-Page PDF Streaming Test** | *(unmeasured)* | `inspect: 2.5 ms` · `2×20-page batches: 206.3 ms` · `peak Py mem: 0.47 MB` |
| **Automated Test Suites** | 136 tests | **166 tests** (`93` backend Jest + `57` Python pytest + `16` Playwright/axe WCAG 2.2 AA) |

---

## License & Legal Notice

### 1. PolyForm Noncommercial License 1.0.0 Overview

**Ledgerlens** is licensed under the **[PolyForm Noncommercial License 1.0.0](LICENSE)**.

| Permitted (Noncommercial Only) | Prohibited Without a Separate Commercial License |
|---|---|
| Personal use, learning, and portfolio study | Running as a paid SaaS, commercial product, or monetized API |
| Academic coursework, university research, and benchmarking | Deploying internally for a for-profit business or enterprise operations |
| Forking and modifying for non-commercial open-source use (with attribution and unchanged license) | Selling, sublicensing, white-labeling, or delivering in paid client / freelance / agency work |

You must retain all copyright, license, and attribution notices in any permitted noncommercial copy or derivative work. See the full legal text in [LICENSE](LICENSE).

### 2. Commercial Misuse & Bangladesh Legal Notice

Unauthorized copying, redistribution, rebranding, or commercial use of this repository (or substantial portions of its source code) outside the scope of the **PolyForm Noncommercial License 1.0.0** violates both the license agreement and applicable intellectual property laws:

- **Copyright Act, 2023 (Bangladesh)** *(repealing the Copyright Act, 2000)*: Computer programs and source code are legally protected as literary works. Copying, modifying, distributing, or commercially exploiting this codebase without written permission from the copyright holder constitutes **copyright infringement**, exposing offenders to:
  - **Civil remedies**: Court injunctions halting use/distribution, monetary damages, account of commercial profits, and seizure of infringing copies.
  - **Criminal penalties**: Statutory fines and imprisonment for willful commercial infringement under the Act.
- **Cyber Security Act, 2023 (Bangladesh)** *(replacing the Digital Security Act, 2018)* & **International Takedowns**: Unlawful digital appropriation, fraudulent commercial misrepresentation, or unauthorized exploitation of protected digital assets may also attract action under applicable Bangladeshi cyber/IP laws, alongside **GitHub DMCA takedown notices** and platform enforcement.

> **Need a Commercial License?**  
> For commercial deployment, enterprise integration, client projects, or custom licensing, contact the author directly for written authorization.

---

## Author & Maintainer

- **Md. Ragib Hasan**
- **Portfolio**: [ragibcs.dev](https://www.ragibcs.dev/)
- **Email**: [hasan2305101775@diu.edu.bd](mailto:hasan2305101775@diu.edu.bd)
- **GitHub**: [@ragibcs/ledgerlens](https://github.com/ragibcs/ledgerlens)
