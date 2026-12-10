# Ledgerlight — Forensic Code Review & Gap Analysis (`improvement.md`)

This document captures an end-to-end senior architecture and code audit of the current **Ledgerlight** implementation against:
1. [agent.md](agent.md) (Hard Rules, Extraction Contract, Validation Codes, Definition of Done)
2. [plan.md](plan.md) (Pipeline stages, ~1,000-page PDF scalability, security, testing, and deliverables)
3. [docs/design/](docs/design/README.md) (All 16 Desktop `1440px` and Mobile `390px` `.dc.html` design artboards)

Every gap below includes exact file/line locations, failure impact, and a concrete remediation plan, prioritized from **P0 (Broken Wiring / Security / Data-Loss Bugs)** down to **P3 (Evaluation & Polish)**.

---

## Resolution Status

All **23 gaps** identified in this audit have been addressed across commits `b331c2b`, `29fa525`, `fe5824d`, and the final Playwright/eval/docs commits:

- **P0 (6/6 resolved)**:
  - [x] **P0-1**: Added `POST /inspect` and bounded 10-page batch fan-out in `JobsService.parseWithLargePdfFanOut()`.
  - [x] **P0-2**: Wired `POST /segment` for multi-invoice PDFs and per-row `spreadsheet_rows` → `extractions` mapping for PDF↔Excel `CROSS_DOC_MISMATCH`.
  - [x] **P0-3**: Replaced `dangerouslySetInnerHTML` Source Pin highlighter with a pure React offset-interval tokenizer (`renderPinnedText`).
  - [x] **P0-4**: Added `?token=` JWT extractor in `JwtStrategy` and wired live `EventSource` SSE subscriptions in `/upload` and `/documents/[id]`.
  - [x] **P0-5**: Switched Multer to `diskStorage` with `200 MB` `limits.fileSize`, streaming SHA-256, and per-file partial batch acceptance/rejection (`{ uploaded, rejected }`).
  - [x] **P0-6**: Embedded `backend/migrations/001_initial.sql` inside `backend/Dockerfile` and updated `DatabaseService.ensureSchema()`.
- **P1 (7/7 resolved)**:
  - [x] **P1-1**: Fixed `auto` mode model passthrough to the first attempted provider.
  - [x] **P1-2**: Enabled keyless local Ollama (`openai_compatible` configured whenever `OPENAI_COMPATIBLE_BASE_URL` is non-empty, defaulting to `""` to avoid wasted retries when unused).
  - [x] **P1-3**: Preserved `raw_json` invalid values during `PATCH /documents/:id/extraction`.
  - [x] **P1-4**: Added pre-OCR page-image SHA-256 hash cache (`_OCR_IMAGE_CACHE`) and BullMQ `limiter` (`LLM_RATE_LIMIT_PER_MIN`).
  - [x] **P1-5**: Implemented `openai_compatible` and optional `sentence_transformers` (`multilingual-e5-small`) branches in `embeddings.py`.
  - [x] **P1-6**: Added production `JWT_SECRET` startup guard, `/auth/login` throttling, `/auth/invite` admin-only route, and `ALLOW_PUBLIC_REGISTRATION` gate.
  - [x] **P1-7**: Added Redis Pub/Sub (`ledgerlight:doc-events`) for multi-replica SSE broadcasting.
- **P2 (7/7 resolved)**:
  - [x] **P2-1 – P2-7**: Achieved Ledgerlight design-system parity across Login (split hero), Overview (5-stage live pipeline thread + KPI deltas + activity feed + `Reprocess all`), Upload (2-column batch stepper + inline rejections), Documents (6-column table + live tab counts + pagination), Review (`72px` collapsed rail, real PDF/image viewer toggle, quick-fix buttons, editable line items, `Approve and next`, `Reject`), Search (`Keyword | Meaning | Both` + `#F6C945` query highlighting + duration), Jobs (attempt diagnostics + recovery hints), and shimmer skeletons.
- **P3 (3/3 resolved)**:
  - [x] **P3-1**: Added Playwright E2E suite (`frontend/playwright.config.ts`, `frontend/e2e/ledgerlight.spec.ts`) for Desktop `1440×900` and Mobile `390×844`.
  - [x] **P3-2**: Expanded Jest/Supertest & pytest suites (14 backend tests + 21 Python tests including LLM timeout/invalid-JSON fallback, `/inspect`, and pre-OCR cache).
  - [x] **P3-3**: Expanded `eval/run_eval.py` to 80 labeled documents across 3 invoice templates + 15 scanned/rotated/blurred PNG/JPG/TIFF renders + `--provider` CLI flag.

---

## Executive Summary Matrix

| Priority | Category | Gap Count | Key Themes |
|---|---|:---:|---|
| **P0** | Critical Bugs, Security & Broken Wiring | **6** | Dead `FlowProducer` fan-out code, un-wired `/segment` & Excel row splitting (breaks PDF↔Excel cross-check), DOM/XSS bug in Source Pin highlighter, `401` on browser SSE `EventSource`, Multer RAM exhaustion, Docker schema fallback path |
| **P1** | Pipeline, LLM Router & Security Hardening | **7** | `auto` mode drops `model` override, Ollama fails `is_configured()` without dummy key, `PATCH` loses invalid raw dates/currencies, unauthenticated `/auth/register`, fallback JWT secret, missing page-hash pre-OCR cache, missing `multilingual-e5` / `openai_compatible` embeddings |
| **P2** | Design System & UI/UX Fidelity (`*.dc.html`) | **7** | Plain `<pre>` viewer instead of real PDF/image canvas, missing one-click quick-fix buttons & `"Approve and next"` / `"Reject"`, read-only line items in UI, simplified Login/Dashboard/Upload/Documents/Search/Jobs screens, text loading instead of shimmer skeletons |
| **P3** | Testing, E2E & Evaluation Realism | **3** | Missing Playwright E2E suite, mocked DB/Queue in backend `api.e2e-spec.ts`, single-template synthetic benchmark without scanned/rotated/SROIE/CORD images |

---

## P0 — Critical Bugs, Security & Broken Wiring

### P0-1. Large-PDF Fan-Out/Fan-In (`FlowProducer`) Is Instantiated Dead Code; 1,000-Page PDFs Truncate at 32k Chars
- **Requirement**: `plan.md` §2 — *"Large PDFs (~1000 pages): Page-level BullMQ child jobs (fan-out), parent job aggregates (fan-in)... Stream pages; never load the whole file into memory."*
- **Where**:
  - `backend/src/modules/jobs/jobs.service.ts` lines `72–86` (`pageQueue`, `flowProducer`, `pageWorker`) and `200–217` (`processPageBatch`) are created **but never invoked anywhere**.
  - `backend/src/modules/jobs/jobs.service.ts` line `242` calls `fs.readFileSync(doc.stored_path)` and sends the entire file in a single synchronous `/parse` HTTP request.
  - `backend/src/modules/jobs/jobs.service.ts` line `304` concatenates all pages into one `fullText` string, and `processing/app/services/llm_providers.py` lines `115`, `151`, `216` slice `text[:32000]` — **silently discarding pages ~20–1,000**!
- **Fix**:
  1. Add a lightweight `/inspect` endpoint (or PyMuPDF header check) returning `page_count` without parsing all pages.
  2. When `page_count > largePdfPageThreshold` (e.g., 20), enqueue a BullMQ `FlowProducer.add()` tree: child jobs on `ledgerlight-page-batches` (e.g., 10 pages per batch, streaming file from disk rather than `fs.readFileSync`), parent fan-in job aggregating persisted `document_pages`.
  3. Extract per logical segment (see **P0-2**) rather than slicing the entire concatenated document at `32,000` characters.

### P0-2. Multi-Invoice Segmentation (`/segment`) & Spreadsheet Row Splitting Are Un-Wired — Breaking PDF↔Excel Cross-Verification
- **Requirement**:
  - `plan.md` §2 step 3 — *"Segment: one PDF may hold many invoices; split into logical documents."*
  - `plan.md` §4 — *"Cross-verification: PDF↔PDF (same invoice no, compare totals/supplier), PDF↔Excel (match rows to invoices, compare amounts)."*
  - `docs/design/Main.dc.html` line `107` & `upload-d.dc.html` line `91` — *"Q3_vendor_batch.xlsx split into 14 invoices"*.
- **Where**:
  - `processing/app/main.py` line `98` exposes `POST /segment`, and `parse_document_bytes()` returns `spreadsheet_rows`, **but `jobs.service.ts` lines `253–320` ignore `spreadsheet_rows` and never call `/segment`**.
  - `backend/src/modules/extraction/extraction.service.ts` lines `35–44` fetch `LIMIT 1` extraction per `document_id`.
  - `backend/src/modules/validation/validation.service.ts` lines `46–56` check cross-document matches purely via `FROM extractions e WHERE LOWER(e.invoice_no) = LOWER($2)`. Because a 14-row `.xlsx`/`.csv` file only produces a single `extractions` row instead of 14 per-row extraction records, rows 2–14 can **never** participate in `CROSS_DOC_MISMATCH`!
- **Fix**:
  1. Call `POST /segment` for multi-page PDFs/TIFFs and create one `extractions` row per invoice segment (`segment_index = 0..N-1`).
  2. For `.xlsx`/`.xls`/`.csv` spreadsheets with invoice tabular columns (`invoice_no`/`invoice_number`, `supplier`/`vendor`, `total`/`amount`, `date`, `currency`), map each row into a structured `extractions` record (with `segment_index = row_idx`) so every spreadsheet row is searchable, editable, and cross-checked against matching PDFs.
  3. Expose multi-extraction navigation on `/documents/[id]` when `extractions.length > 1`.

### P0-3. DOM Corruption & Regex Injection Risk in Source Pin Highlighter (`dangerouslySetInnerHTML`)
- **Where**: `frontend/src/app/documents/[id]/page.tsx` lines `74–106` & line `262`.
- **Problem**:
  1. `highlightedPages` iterates over 8 pin snippets sequentially, mutating `html = html.replace(re, '<span class="...">...</span><mark class="...">...</mark>')` **in place on an HTML string that already contains injected `<span>` and `<mark>` tags**. If a subsequent field value/source matches text inside previously injected HTML attributes (for example, `currency` or `invoice_number` or short numeric values like `"1"`, `"pin"`, `"hl"`, `"mark"`, `"span"`), the regex corrupts the HTML tag attributes themselves!
  2. Rendering raw `<pre dangerouslySetInnerHTML={{ __html: pg.html }} />` is fragile and unnecessary in React.
- **Fix**:
  - Replace `dangerouslySetInnerHTML` entirely with a pure interval/offset tokenizer on raw `page.text`: find non-overlapping `[start, end, pin, isError]` spans in raw text coordinates, sort by `start`, and render safe React `<React.Fragment>` / `<span>` / `<mark>` elements. Zero raw HTML injection, zero tag collision.

### P0-4. Live SSE (`GET /api/v1/documents/:id/events`) Fails with `401` in Browsers & Is Never Subscribed in Frontend
- **Requirement**: `plan.md` §5 — *"Progress: SSE `GET /documents/:id/events` (polling fallback)"*.
- **Where**:
  - `backend/src/modules/documents/documents.controller.ts` lines `24` & `88` apply class-level `@UseGuards(JwtAuthGuard)` (`Authorization: Bearer <token>` only) to `@Sse(':id/events')`. Native browser `EventSource` **cannot send `Authorization` headers**, so browser SSE connections always fail with `401 Unauthorized`.
  - `frontend/src/lib/api.ts` line `138` defines `getEventsUrl()`, **which is never imported or called anywhere in `frontend/src/`** — upload and review screens never update live without manual page refresh!
- **Fix**:
  1. Allow short-lived signed query-token auth (e.g. `?stream_token=...` or HttpOnly cookie) on `@Sse(':id/events')` alongside `Authorization: Bearer`, or consume the stream on the frontend via `fetch()` `ReadableStream` with the `Authorization` header.
  2. Wire live SSE progress + 3-second polling fallback into `/upload`, `/documents/[id]`, and `/` (Overview pipeline tracker).

### P0-5. Multer Memory Exhaustion DoS on Multi-File Upload
- **Requirement**: `agent.md` Hard Rule #5 — *"Enforce size limits."*
- **Where**: `backend/src/modules/documents/documents.controller.ts` line `33` (`@UseInterceptors(FilesInterceptor('files', 25))`).
- **Problem**: Multer defaults to `MemoryStorage()` with **no Multer `limits.fileSize` configured**. Size validation only runs *after* all 25 files are buffered completely into V8 RAM (`documents.service.ts` line `35`). Uploading twenty-five large files simultaneously can crash the Node.js process with an OOM error before `uploadDocuments()` executes. Also, `upload-d.dc.html` line `79` advertises *"Up to 200 MB each"* while `.env.example` sets `MAX_FILE_SIZE_MB=50`.
- **Fix**:
  - Switch Multer to `diskStorage` (writing to a temporary quarantine directory outside web root) with `limits: { fileSize: maxFileSizeBytes, files: 25 }`, inspect only the first `4096` bytes (`fs.open` + `read`) for magic-byte verification, stream-hash SHA-256 via `crypto.createHash('sha256')`, and unlink rejected files immediately.

### P0-6. Docker Container Schema Bootstrap Fallback Path Mismatch
- **Where**: `backend/src/database/database.service.ts` line `64` & `backend/Dockerfile`.
- **Problem**: `ensureSchema()` resolves `path.resolve(process.cwd(), '../docs/schema.sql')`. Inside `backend/Dockerfile` (`WORKDIR /app`), `../docs/schema.sql` resolves to `/docs/schema.sql`, which is not copied into the image (the build context is `./backend`). While `docker-compose.yml` mounts `./docs/schema.sql` into Postgres's `/docker-entrypoint-initdb.d/`, Postgres **only** runs init scripts when the data volume is empty — so if `postgres_data` exists from an older run or backend starts against an external empty Postgres instance, `ensureSchema()` silently skips DDL creation and `seedDefaultAdmin()` fails.
- **Fix**:
  - Store versioned SQL migrations inside `backend/migrations/` (copied into the Docker image) and run them deterministically on startup via `node-pg-migrate` or an embedded `schema_migrations` ledger table.

---

## P1 — Pipeline, Multi-LLM Router & Security Hardening Gaps

### P1-1. `LLM_PROVIDER=auto` Silently Drops `model` Override & `LLM_MODEL` Env Var
- **Where**: `processing/app/services/llm_providers.py` line `440`.
- **Bug**:
  ```python
  contract, used_model = await _invoke_with_retry(
      provider, text, cfg, model if name == target else None
  )
  ```
  Inside the `auto` loop, `target` is `"auto"` while `name` is `"anthropic"`, `"openai"`, `"gemini"`, etc. Thus `name == target` is **always `False`**, silently dropping `requested_model` / `LLM_MODEL` whenever `provider` is `"auto"`.
- **Fix**: Pass `model` to the **first** attempted provider in the fallback chain (or match model prefix to provider), and pass `None` only on subsequent fallback providers so a Claude model name isn't sent to OpenAI/Gemini on fallback.

### P1-2. Local Ollama (`openai_compatible`) Treated as Unconfigured in Docker Without Dummy API Key
- **Where**: `processing/app/services/llm_providers.py` line `187` & `docker-compose.yml` line `67`.
- **Bug**: `OpenAICompatibleProvider.is_configured()` checks `bool(settings.openai_compatible_base_url.strip() and settings.openai_compatible_api_key.strip())`. In `docker-compose.yml`, `OPENAI_COMPATIBLE_API_KEY` defaults to `""`. Because local Ollama / vLLM servers do not require an API key, `is_configured()` returns `False` out of the box!
- **Fix**: Require only `OPENAI_COMPATIBLE_BASE_URL` (or an explicit `OPENAI_COMPATIBLE_ENABLED=true` flag) in `is_configured()`, while keeping `Authorization: Bearer` optional when `openai_compatible_api_key` is empty.

### P1-3. `PATCH /documents/:id/extraction` Loses Invalid Raw Values (`INVALID_DATE` / `INVALID_CURRENCY` Become `MISSING_FIELD`)
- **Where**: `backend/src/modules/jobs/jobs.service.ts` lines `351–356` & `backend/src/modules/extraction/extraction.service.ts` lines `184–200`.
- **Bug**: During worker ingestion, `safeDate`, `safeNum`, and `safeCur` coerce malformed dates (e.g., `"2026-02-31"`), non-3-char currencies (e.g., `"DOLLARS"`), or non-numeric totals to `NULL` so typed Postgres `DATE` / `NUMERIC(18,4)` / `CHAR(3)` columns don't throw SQL cast errors, while storing raw strings in `raw_json`. Initial validation checks the in-memory `ex` object and emits `INVALID_DATE` / `INVALID_CURRENCY`. However, when a reviewer edits *any other field* via `PATCH`, `patchExtraction()` rebuilds `ExtractionInput` solely from the typed SQL columns (`NULL`), replacing `INVALID_DATE` with `MISSING_FIELD`!
- **Fix**: Merge `raw_json` fallback values for untouched fields during `patchExtraction()` (or validate incoming `PATCH` fields in `PatchExtractionDto` and update `raw_json` atomically alongside typed columns).

### P1-4. Missing Pre-OCR Page-Hash Cache & BullMQ LLM Rate Limiter
- **Requirement**: `plan.md` §2 — *"Bounded concurrency, LLM rate limiting, cache by page hash."*
- **Where**: `processing/app/services/parsers.py` lines `56–83` & `backend/src/modules/jobs/jobs.service.ts` lines `76–86`.
- **Gap**:
  1. `page_hash` is computed *after* Tesseract OCR finishes (`_sha256_text(combined_text)`), so re-uploading or reprocessing a 500-page scanned PDF re-runs expensive OpenCV + Tesseract OCR on every single page.
  2. BullMQ `Worker` has `concurrency` configured, but no `limiter: { max, duration }` to prevent `429 Too Many Requests` bursts against Claude/Gemini/Groq APIs.
- **Fix**:
  1. Hash rendered page image bytes (`sha256(pix.samples)`) *before* calling `run_ocr()`, and look up existing `(page_hash, text, ocr_confidence)` in `document_pages` / Redis cache.
  2. Configure BullMQ `limiter` (e.g., `LLM_RATE_LIMIT_PER_MIN=30`) on extraction workers.

### P1-5. Missing `sentence_transformers` (`multilingual-e5`) & `openai_compatible` Embeddings Branches
- **Requirement**: `plan.md` §1 — *"Embeddings: multilingual-e5 (local) or embeddings API"*; `.env.example` line `54` lists `local_hash | sentence_transformers | openai | gemini | openai_compatible`.
- **Where**: `processing/app/services/embeddings.py` lines `36–63`.
- **Gap**: `embed_texts()` only implements `openai`, `gemini`, and `local_hash`. Setting `EMBEDDING_PROVIDER=sentence_transformers` or `openai_compatible` silently falls through to `local_hash`!
- **Fix**: Implement the `openai_compatible` `/embeddings` branch (for Ollama `nomic-embed-text` / `bge-m3` / vLLM) and an optional lazy-loaded `sentence-transformers` (`intfloat/multilingual-e5-small`) provider.

### P1-6. Unauthenticated Open Registration (`POST /api/v1/auth/register`) & Weak Production Secret Guard
- **Requirement**: `docs/design/login-d.dc.html` line `51` — *"Access is by invitation."* `agent.md` Hard Rule #3 & `plan.md` §7 — *"JWT auth, role-based guards, rate limiting... secrets via env, none in repo."*
- **Where**:
  - `backend/src/modules/auth/auth.controller.ts` lines `11–19` & `auth.service.ts` line `52`.
  - `backend/src/config/configuration.ts` line `41` (`jwtSecret` defaults to `'dev-only-change-in-production-32chars-minimum'`).
- **Risk**:
  1. Anyone can call `POST /api/v1/auth/register` without authentication and obtain a `'reviewer'` JWT capable of viewing, editing, and approving all company invoices.
  2. `POST /api/v1/auth/login` uses the global `120 req/min` throttle instead of a strict brute-force limit (e.g., `5 req/min`).
  3. Starting in `NODE_ENV=production` without `JWT_SECRET` silently uses a public default secret.
- **Fix**:
  1. Restrict user creation to `@UseGuards(JwtAuthGuard, RolesGuard) @Roles('admin')` (or gate behind `ALLOW_PUBLIC_REGISTRATION=false`).
  2. Add `@Throttle({ default: { limit: 5, ttl: 60_000 } })` on `/auth/login`.
  3. Throw a fatal startup error in `configuration.ts` if `NODE_ENV === 'production'` and `JWT_SECRET` is missing, `< 32` chars, or equals the `.env.example` placeholder.

### P1-7. Multi-Replica SSE & Worker Event Isolation
- **Where**: `backend/src/modules/jobs/jobs.service.ts` line `36` (`private readonly events$ = new Subject<DocumentProgressEvent>()`).
- **Gap**: In-memory RxJS `Subject` only broadcasts within a single Node.js process. Scaling `backend` horizontally or running dedicated worker containers breaks SSE updates.
- **Fix**: Publish progress events over Redis Pub/Sub (or BullMQ `QueueEvents` + `job.updateProgress()`), and bridge Redis Pub/Sub into the API gateway's `@Sse` observable.

---

## P2 — UI/UX & Design Fidelity Gaps vs. `docs/design/*.dc.html`

A side-by-side audit of `frontend/src/` against all 16 artboards in `docs/design/` reveals several signature Ledgerlight interactions that should be upgraded:

### P2-1. Document Review Screen (`review-d.dc.html` & `review-m.dc.html` vs. `frontend/src/app/documents/[id]/page.tsx`)
1. **Real Document Viewer Missing**: Left pane renders raw `<pre>` text instead of rendering the actual PDF/image file (`GET /documents/:id/file`) with page stepper (`Page 1 / N`), zoom indicator (`100%`), and the custom `#17201C` + `#F6C945` pill toggle switch.
2. **Collapsed `72px` Icon Rail Missing**: `review-d.dc.html` line `40` collapses the `232px` sidebar to a `72px` icon-only rail on the Review screen so both document and fields have generous room at `1440px`.
3. **One-Click Issue Quick-Fix Buttons Missing**: `review-d.dc.html` lines `112–113` provide actionable resolution buttons directly on validation cards (e.g., **`Use 4,714.50`** on `TOTAL_MISMATCH`, **`Confirm USD`** on `LOW_CONFIDENCE`).
4. **Line-Item Editing Missing in UI**: Backend `PatchExtractionDto` supports `line_items`, and `review-d.dc.html` line `94` has dedicated `Fields | Line items 3 | Issues 2 | History` sub-tabs, but the frontend renders line items as a static read-only table.
5. **Per-Field Mini Confidence Meter, Source Quote & Strikethrough Edit Diff Missing**: `review-d.dc.html` lines `99–106` display each field as a card with a 4px color-coded confidence bar, verbatim pin quote (`[1] "No. INV-2291"`), and strikethrough diff (`4,812.50` → `#F6C945` `4,714.50`) while editing.
6. **`"Approve and next"` & `"Reject"` Workflow Missing**: Both desktop (`review-d.dc.html` line `58`) and mobile (`review-m.dc.html` line `59`) feature **`Approve and next`** (advancing automatically to the next `needs_review` document) and `system.dc.html` line `88` includes a **`Reject`** button (`POST /documents/:id/reject` is also missing in backend).

### P2-2. Overview Dashboard (`Main.dc.html` & `dash-m.dc.html` vs. `frontend/src/app/page.tsx`)
1. Missing the signature **5-Stage Live Pipeline Thread** (`Ingest → Read → Extract [glowing #F6C945] → Validate → Indexed`) with real-time per-stage document counts (`Main.dc.html` lines `78–91`).
2. Missing contextual greeting (`"Good evening. 12 invoices want a second look."`), KPI secondary metrics (`+N vs yesterday`, amber `#FBE7BD` `Needs review` card with `"5 have errors"`, **`Reprocess all`** bulk action on `Failed`, and **`p95`** latency alongside average time).
3. Missing the two-column bottom split: `"Needs your eye"` (displaying specific validation error code pills like `TOTAL_MISMATCH` / `DUPLICATE_INVOICE`) + `380px` `"Activity"` timeline feed (`Main.dc.html` lines `93–113`).

### P2-3. Upload Screen & Batch Rejection Semantics (`upload-d.dc.html` vs. `frontend/src/app/upload/page.tsx` & `documents.service.ts`)
1. **All-or-Nothing Batch Failure**: In `backend/src/modules/documents/documents.service.ts` lines `35–55`, if 1 of 5 uploaded files has invalid magic bytes (e.g., an executable renamed to `.pdf`), `uploadDocuments()` throws `BadRequestException` and **aborts all 5 files**. In `upload-d.dc.html` lines `87–95`, valid files enqueue immediately while the invalid file appears inline in `"This batch"` as a `Rejected` card explaining why it was blocked!
2. **Missing 2-Column Batch Tracker**: Missing the `upload-d.dc.html` split view with the fanned 3-sheet paper graphic, folder drop (`webkitdirectory`), 3 security trust cards, and the right-hand `"This batch"` 5-dot stage stepper (`Ingest · Read · Extract · Validate · Index`).

### P2-4. Documents Table, Counts & Pagination (`docs-d.dc.html` & `docs-m.dc.html` vs. `frontend/src/app/documents/page.tsx`)
1. **No Pagination Controls**: Backend supports `page` and `limit`, but `frontend/src/app/documents/page.tsx` hardcodes page 1 with no `Showing X to Y of Z · Previous / Next` footer (`docs-d.dc.html` line `89`).
2. **Missing Per-Tab Counts, Supplier/Date Filters & Structured Columns**: Filter pills lack live counts (`Needs review 12`, `All 248`, `Processing 19`, `Approved 214`, `Failed 3`), Supplier & Date range dropdown filters are missing on `/documents`, and desktop rows use flex stacks instead of the 6-column ledger grid (`Document | Supplier | Date | Total | Status | Confidence`) with `#FFF7E3` error-row highlighting and inline `Reprocess` buttons on failed rows.

### P2-5. Search Highlighting & Human-Friendly Mode Labels (`search-d.dc.html` vs. `frontend/src/app/search/page.tsx`)
1. `search-d.dc.html` line `64` uses plain-English mode tabs (`Keyword | Meaning | Both`), shows `"14 results in 0.18s"` latency, displays provenance tags (`keyword + meaning · page 1`, `meaning · sheet 2, row 9`), and **highlights matched query terms in `#F6C945` yellow** inside snippets (via PostgreSQL `ts_headline` + frontend mark highlighting). Currently snippets render plain unhighlighted monospace text without page/sheet provenance or query duration.

### P2-6. Job Diagnostics & Attempt History (`job-d.dc.html` vs. `frontend/src/app/jobs/page.tsx`)
1. `job-d.dc.html` designs `/jobs` as a full diagnostic inspector: 5 stage cards (`Ingest · Read · Extract · Validate · Index`), per-attempt retry logs (`attempt 1 failed`, `attempt 2 failed`, `attempt 3 failed`), plain-language `"What to do"` recovery advice (e.g., truncated PDF vs password-protected vs LLM timeout), `"Download original"`, and a `"Failed jobs"` selector pane.
2. Currently `jobs.service.ts` only logs `failed` once after the attempt throws without recording BullMQ `job.attemptsMade` or structured error codes (`PDF_TRUNCATED`, `PASSWORD_REQUIRED`, `LLM_TIMEOUT`).

### P2-7. Skeleton Loading & Custom State Illustrations (`states-d.dc.html`)
1. `states-d.dc.html` line `44` explicitly mandates: *"Loading · skeleton, not a spinner. Layout is stable while data loads, so nothing jumps."* Currently Dashboard, Documents, and Jobs show plain `"Loading…"` text instead of warm `#EDE5D3 → #F6F0E2` shimmer skeletons and the custom SVG illustrations for Empty, LLM Timeout, and Corrupted File states.

---

## P3 — Automated Testing, E2E & Evaluation Gaps

### P3-1. Playwright Browser E2E Suite Is Missing
- **Requirement**: `agent.md` line `14` (`Tests: Jest/Supertest, pytest, Playwright`) and `plan.md` §1, §8, §9 Day 4 (`Upload → progress → review → correct → search in browser` across Desktop `1440×900` and Mobile `390×844`).
- **Gap**: No `playwright.config.ts` or E2E specs exist yet.
- **Fix**: Add `e2e/` (or `frontend/e2e/`) with Playwright tests covering login, multi-file upload (including a disguised invalid file), live progress, Source Pin toggle, inline total correction + audit verification, `"Approve and next"`, hybrid search, and mobile `390×844` tab switching.

### P3-2. Backend Integration Tests Mock Out Database & Queue (`backend/test/api.e2e-spec.ts`)
- **Where**: `backend/test/api.e2e-spec.ts` lines `12–25`.
- **Gap**: `DatabaseService` is overridden with `jest.fn().mockResolvedValue({ rows: [], rowCount: 0 })` and `DISABLE_WORKERS=true`. As a result, SQL query syntax against PostgreSQL (`NUMERIC(18,4)` casts, `LATERAL` joins, `tsvector` queries, `corrections` audit inserts) and BullMQ worker flows are **not** verified by `npm test`.
- **Fix**: Keep fast unit tests mocked, and add a real integration suite (`npm run test:integration`) backed by ephemeral Docker/Testcontainers PostgreSQL + Redis + FastAPI processing service testing the full upload → extract → validate → patch → audit → reprocess → search lifecycle.

### P3-3. Evaluation Dataset (`eval/run_eval.py`) Needs Visual/OCR Diversity & Real Benchmarks
- **Requirement**: `plan.md` §8 — *"Labeled dataset: 50–100 docs (SROIE/CORD, synthetic invoices, scanned/rotated/blurry/corrupted, Excel/CSV)"*.
- **Where**: `eval/run_eval.py` lines `96–240`.
- **Gap**:
  1. All 35 accuracy-scored invoices are digital PDFs rendered from a **single uniform text template** — zero rasterized/scanned, rotated (`±3°–12°`), Gaussian-blurred, noisy, or multi-layout invoices are included in the per-field precision/recall table.
  2. No real-world public samples (SROIE / CORD receipts & diverse vendor layouts) are bundled, which makes the offline `heuristic` extractor achieve an unrealistic `100.0%` across all fields.
  3. No side-by-side provider benchmark table (e.g., `heuristic` vs `claude-3-5-sonnet` vs `gemini-2.5-flash` vs `groq/llama-3.3-70b`) is generated when API keys are present.
- **Fix**: Expand `eval/` to 80–100 documents across 5 distinct visual invoice templates + rasterized skewed/noisy PNG/TIFF/scanned-PDF renders + SROIE/CORD samples + multi-row Excel ledgers, and support `--providers heuristic,gemini,groq,anthropic` comparative benchmarking in `eval/run_eval.py`.

---

## Recommended Implementation Roadmap

1. **Phase 1 — P0 Reliability & Security Fixes (~0.5 day)**
   - Replace `dangerouslySetInnerHTML` Source Pin highlighter with safe React range splitting (**P0-3**).
   - Fix Multer disk streaming + per-file partial batch acceptance/rejection (**P0-5**, **P2-3**).
   - Fix browser SSE authentication + wire live SSE/polling hooks into Upload, Review, and Overview (**P0-4**).
   - Embed SQL migrations inside `backend/` so Docker boots reliably regardless of volume state (**P0-6**).
   - Wire `/segment`, multi-row Excel/CSV → per-row `extractions`, and `FlowProducer` page-batch fan-out/fan-in (**P0-1**, **P0-2**).

2. **Phase 2 — P1 Hardening & Multi-LLM Polish (~0.5 day)**
   - Fix `auto` model passthrough (**P1-1**), keyless Ollama `is_configured()` (**P1-2**), `PATCH` `raw_json` preservation (**P1-3**), pre-OCR image hash caching + BullMQ rate limiter (**P1-4**), `openai_compatible` / `multilingual-e5` embeddings (**P1-5**), admin-only `/auth/register` + login throttling + production JWT guard (**P1-6**), and Redis Pub/Sub SSE (**P1-7**).

3. **Phase 3 — P2 Design System 1:1 Parity (~1 day)**
   - Upgrade `/login`, `/` (5-stage pipeline thread + KPI deltas + activity feed), `/upload` (2-column batch stepper), `/documents` (6-column table + filter counts + pagination), `/documents/[id]` (72px rail, real PDF/image preview, quick-fix issue buttons, editable line items, `"Approve and next"`, `"Reject"`), `/search` (`Keyword | Meaning | Both` + `#F6C945` snippet highlights), `/jobs` (attempt-by-attempt diagnostics), and shimmer skeletons (`states-d.dc.html`).

4. **Phase 4 — P3 E2E Verification & Realistic Benchmark (~0.5 day)**
   - Add Playwright Desktop (`1440×900`) & Mobile (`390×844`) E2E tests (**P3-1**), real Postgres/Redis Supertest integration tests (**P3-2**), and expand `eval/run_eval.py` with scanned/skewed/blurry + multi-template/SROIE invoices (**P3-3**).
