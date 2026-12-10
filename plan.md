# plan.md — AI-Powered Document Intelligence System

Deadline: 5 days. Stack follows the assignment's suggested technologies; every deviation is justified in the README.

## 1. Tech Stack (assignment-aligned)

| Area | Choice | Why |
|---|---|---|
| Frontend | Next.js (App Router) + TypeScript + Tailwind | Suggested; SSR, fast to build; responsive for mobile + desktop |
| Backend API | Node.js + NestJS | Suggested; modular, DI, validation pipes, guards |
| Queue | Redis + BullMQ | Suggested; retries, backoff, concurrency, flows (fan-out/fan-in) |
| OCR / parsing service | Python + FastAPI | Python OCR tools are suggested; internal service called by the BullMQ workers |
| PDF text | PyMuPDF | Fast digital-PDF text, detects pages with no text layer |
| OCR | Tesseract (PaddleOCR optional) + OpenCV preprocessing | Deskew, denoise, threshold for poor images |
| Spreadsheets | pandas + openpyxl + xlrd | .xlsx, .xls, CSV, multiple sheets |
| LLM | Claude API (JSON-schema / tool-use output) | Structured extraction, can return null instead of guessing |
| Database | PostgreSQL | Metadata, JSON results, full-text search (tsvector), audit history |
| Vector DB | Qdrant | Semantic search over chunks |
| Embeddings | multilingual-e5 (local) or embeddings API | Semantic search quality |
| Tests | Jest + Supertest (NestJS), pytest (Python), Playwright (e2e) | Cover every layer |
| Packaging | Docker Compose | One-command run |

## 2. Architecture

```
Next.js UI ──REST──> NestJS API ──enqueue──> Redis (BullMQ)
                         │                        │
                         │                 NestJS workers
                         │                        │ HTTP
                         │              Python Processing Service
                         │              (type detect, PDF, OCR, sheets)
                         │                        │
                         │                 LLM extraction (Claude)
                         │                        │
                         │                 Validation engine
                         ▼                        ▼
                    PostgreSQL <──────────── Qdrant (embeddings)
                    Files: local disk / S3-compatible
```

### Per-file pipeline
1. **Ingest**: magic-byte type check, size limit, SHA-256 hash, store original, create `documents` row.
2. **Route**: digital PDF → PyMuPDF; scanned PDF/image → render + preprocess + OCR; TIFF → split frames; XLSX/XLS/CSV → per-sheet parse; corrupted → `failed` with reason, reprocessable.
3. **Segment**: one PDF may hold many invoices; split into logical documents.
4. **Classify**: invoice vs non-invoice before spending LLM calls.
5. **Extract**: LLM with strict schema; each field = value + confidence + source snippet; missing = `null`.
6. **Validate**: rule engine (section 4).
7. **Index**: chunk text, embed to Qdrant, tsvector in Postgres.

### Large PDFs (~1000 pages)
- Page-level BullMQ child jobs (fan-out), parent job aggregates (fan-in).
- OCR only pages without a text layer.
- Bounded concurrency, LLM rate limiting, cache by page hash.
- Stream pages; never load the whole file into memory.

## 3. Database Schema (core)

- `documents`: id, filename, mime, sha256, size, status, source_type, uploaded_by, uploaded_at
- `document_pages`: document_id, page_no, text, ocr_used, ocr_confidence
- `extractions`: id, document_id, invoice_no, invoice_date, supplier, customer, subtotal, tax, total, currency, raw_json, field_confidence, needs_review, version
- `line_items`: extraction_id, description, qty, unit_price, amount
- `validation_issues`: extraction_id, code, severity, field, message, resolved
- `corrections`: extraction_id, field, old_value, new_value, user_id, created_at
- `processing_events`: document_id, stage, status, duration_ms, error, created_at
- `chunks`: document_id, page_no, text, tsv, qdrant_point_id
- `users`: id, email, password_hash, role

Money columns: `NUMERIC(18,4)`, never float.

## 4. Validation Rules

- **Missing**: invoice number, date, supplier, total, currency required.
- **Numeric**: line `qty × unit_price = amount`; sum(lines) = subtotal; subtotal + tax = total (tolerance configurable); no negative totals.
- **Duplicates**: same file hash, or same (supplier, invoice_no, total).
- **Format**: date parses, currency is valid ISO 4217.
- **Cross-verification**: PDF↔PDF (same invoice no, compare totals/supplier), PDF↔Excel (match rows to invoices, compare amounts).
- **Output**: each issue is `error` or `warning`; any error or low confidence sets `needs_review = true`.

## 5. REST API

- `POST /auth/login`
- `POST /documents` (multi-file upload, returns job ids)
- `GET /documents` (filters, pagination), `GET /documents/:id` (status, progress, history)
- `GET /documents/:id/extraction`
- `PATCH /documents/:id/extraction` (manual correction, audited)
- `POST /documents/:id/reprocess`
- `GET /search?q=&mode=keyword|semantic|hybrid&supplier=&date_from=&date_to=&needs_review=`
- `GET /documents/:id/validation`
- `GET /health`, `GET /metrics`
- Progress: SSE `GET /documents/:id/events` (polling fallback)

## 6. Frontend (React/Next.js) + Figma

Screens (each designed for **Desktop 1440** and **Mobile 390**):
1. Login
2. Dashboard (counts: processed, needs review, failed; recent activity)
3. Upload (drag-drop multi-file, per-file progress)
4. Documents list (status badges, filters)
5. Document detail / review (viewer + extracted fields + validation issues + inline edit)
6. Search (keyword/semantic toggle, filters, results)
7. Processing history / job detail (failed, reprocess)
8. States: empty, loading, error, corrupted file

Design system: colors (status: success/warning/error/info), type scale, spacing, components (button, input, badge, table, card, progress bar, toast, modal, file chip).
Responsive rules: desktop = sidebar + split view; mobile = bottom nav + stacked tabs (Document / Fields / Issues).

## 7. Security

- JWT auth, role-based guards, rate limiting, helmet, CORS allowlist
- Magic-byte validation, size limits, sanitized filenames, files outside web root
- Parameterized queries only; DTO validation; secrets via env, none in repo
- Audit log for corrections

## 8. Testing & Evaluation

- Unit: PDF text, OCR, spreadsheet parser, extraction schema, each validation rule
- Integration: API endpoints, queue flow, reprocess
- Failure: corrupted file, empty PDF, wrong extension, password-protected PDF, LLM timeout/invalid JSON, duplicate upload
- Labeled dataset: 50–100 docs (SROIE/CORD, synthetic invoices, scanned/rotated/blurry/corrupted, Excel/CSV)
- Report **measured**: per-field accuracy/precision/recall, line-item accuracy, avg + p95 time per page/doc, success rate, failure rate, validation catch rate on injected errors. Include weak spots honestly.

## 9. Five-Day Schedule

| Day | Goals | Done when |
|---|---|---|
| 1 | Repo, Docker Compose, DB schema + migrations, NestJS skeleton, upload API, Python service with PDF/CSV/Excel parsing, Figma design started | Upload a PDF/CSV/XLSX and see parsed text in DB |
| 2 | OCR + preprocessing, LLM extraction, validation engine, extraction tests, Figma finished | Invoice file → JSON + validation issues |
| 3 | BullMQ fan-out for large PDFs, status/reprocess/correction APIs, keyword + semantic search, auth + security | Full backend flow works via API |
| 4 | Next.js UI from Figma (desktop + mobile), e2e flow | Upload → progress → review → correct → search in browser |
| 5 | Labeled eval + metrics, failure tests, README, architecture diagram, schema, AI prompts + disclosure, walkthrough video | All 9 deliverables present |

## 10. Deliverables Checklist

- [x] Git repo
- [x] README + setup
- [x] Architecture diagram + DB schema
- [x] Working backend + frontend
- [x] PDF / image / Excel / CSV pipelines
- [x] Automated tests + results
- [x] Evaluation report (real metrics)
- [ ] Recorded walkthrough
- [x] AI prompts + AI-assisted development disclosure

## 11. Risks

| Risk | Mitigation |
|---|---|
| LLM hallucination | Strict schema, nullable fields, verify extracted value appears in source text |
| Slow OCR on 1000 pages | Parallel workers, OCR only text-less pages |
| LLM cost / rate limits | Classifier first, caching, backoff |
| Two services (Node + Python) overhead | Thin internal HTTP contract, shared Docker Compose |
| Scope creep | Finish vertical slice first, polish later |
