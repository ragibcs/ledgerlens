# Changelog

All notable changes to **Ledgerlens** are documented in this file.

## [2.0.0] - 2026-12-13

Enterprise-grade V2.0 upgrade delivering measurable AI extraction accuracy gains on unseen layouts, advanced OCR preprocessing, multi-field cross-document verification, backward-compatible multi-user Auth/RBAC, extended financial fields, advanced search filters, and UI V2.0.

### Added & Upgraded
- **AI Extraction & Grounding V2.0 (`processing/`)**:
  - Fixed European decimal grounding (`1.234,50`) and European dot dates (`DD.MM.YYYY`) in `verifier.py`, added NFKC Unicode/OCR normalization, and upgraded `HeuristicProvider` (`ledgerlens-heuristic-v2`) + LLM schemas/prompts to extract 13 fields including `due_date`, `discount`, `supplier_address`, `customer_address`, and `payment_info`.
  - Held-out unseen-layout digital PDF accuracy jumped from **`0.0%–33.3%`** across 6 fields to **`100.0%` exact match & F1 across all 8 benchmark fields + `15/15` line-item counts** (without modifying ground-truth labels).
- **Advanced OCR Engine (`ocr.py`, `parsers.py`)**:
  - Added automatic 90°/180°/270° OSD orientation detection, CLAHE local contrast enhancement, quality-weighted pass selection, and pre-OCR hash caching for direct images & multi-frame TIFFs.
- **Financial Validation & 7-Field Cross-Document Verification (`backend/validation`)**:
  - Exact-Decimal `subtotal - discount + tax = total` validation, `due_date < invoice_date` warnings, and 7-dimension `CROSS_DOC_MISMATCH` diffs (`supplier`, `invoice_date`, `currency`, `subtotal`, `tax`, `total`, `line_items`) with per-field `original_value`, `compared_value`, `difference`, `page_number`, and `review_status`.
- **Database Migration `008_v2_fields_and_search.sql` & Search V2**:
  - Added V2 extraction columns, RBAC lockout columns, 8 search/validation indexes, and `currency`, `amount_min`, `amount_max`, and `validation_status` filters across keyword & semantic search.
- **Backward-Compatible Multi-User Auth & RBAC (`backend/auth`)**:
  - Added `AUTH_MODE=optional|required`, `scrypt` password hashing, HMAC-SHA256 httpOnly session cookies, 5-attempt account lockout, `@Roles('admin' | 'reviewer' | 'viewer')`, and `/api/v1/auth/*` endpoints.
- **Ledgerlens UI V2.0 (`frontend/`)**:
  - Dashboard Extraction Confidence & Financial Discrepancy Bento Strip, Search V2 advanced filters + quick suggestions + recent history, Review V2 extended fields + multi-field cross-doc comparison table, and Settings V2 OCR language & Decimal validation tuning (`16/16` Playwright + WCAG 2.2 AA axe passed).
- **Evaluation & Load Verification**:
  - Added F1-score, classification accuracy (`98.8%`), held-out/scanned line-item accuracy, 5/5 concurrent upload smoke test, and 1,000-page PDF streaming benchmark (`2.5 ms` inspect, `206.3 ms` for `2×20` page batches, `0.47 MB` peak Python memory).

## [1.0.0] - 2026-12-13

Initial production release of **Ledgerlens — AI-Powered Document Intelligence System**.

### Core Platform & AI Extraction
- **Multi-Format Document Ingestion**: Supports digital & scanned PDFs (streaming large multi-page PDFs with page-batch fan-out/fan-in), PNG, JPG, multi-frame TIFF, XLSX, XLS, and CSV — strictly validated by binary magic bytes.
- **Projection-Profile Deskew & Multi-Pass OCR**: OpenCV projection-profile deskewing, LANCZOS4 upscaling, unsharp masking, and multi-pass Tesseract 5.5.0 OCR for clean and rotated scans.
- **Multi-Provider LLM Router & Bounded Self-Correcting Harness**: Supports `Google Gemini`, `OpenAI`, `Anthropic Claude`, `Groq`, `OpenAI-Compatible` (`Ollama`, `vLLM`, `OpenRouter`, `DeepSeek`, `LM Studio`), and zero-cost `Offline Heuristic`. Every extracted field is strictly grounded against verbatim source text and verified with exact `Decimal` invariants.
- **In-App Encrypted LLM Settings (`/settings`) & Welcome Setup Wizard**: Configure providers, API keys (encrypted at rest via `AES-256-GCM`), default models, fallback order, and semantic embeddings directly in the UI with live **Test connection** verification and zero container restarts.
- **11-Rule Exact-Decimal Validation Engine**: Exact `Decimal` / `decimal.js` / `NUMERIC(18,4)` validation covering missing fields, number parsing, line totals, subtotals, grand totals, ISO 4217 currencies, date validation, duplicate invoices, duplicate SHA-256 files, cross-document mismatches (`PDF↔PDF` & `PDF↔Excel/CSV`), and low-confidence flagging.
- **Hybrid Keyword + Semantic Search**: PostgreSQL `tsvector` full-text search fused with Qdrant vector similarity via Reciprocal Rank Fusion (RRF), plus supplier, date range, and review status filters.
- **Scalable Async Pipeline**: Redis + BullMQ workers, live Server-Sent Events (SSE) progress streaming, DLQ inspection, and non-destructive reprocessing.

### Frontend & User Experience
- **Architectural Blueprint Light & Dark Design System**: Dual-scale grid canvas, glassmorphism + neomorphism bento cards, cursor-tracking spotlight surfaces, animated border beams, global top route-progress bar, and CSS shimmer loaders.
- **Guided Upload Studio (`/upload`)**: 3-step visual workflow, drag-and-drop Beam Dropzone, staged batch summary, inline AI engine override, and sticky live SSE progress studio.
- **Audited Review Workspace (`/documents/:id`)**: Interactive numbered **Source Pins**, side-by-side cross-document mismatch comparison, version history & restore, unsaved-change protection, one-click CSV/JSON export, and guarded Bulk Approve.
- **WCAG 2.2 AA Accessibility**: Verified with Playwright + axe-core (`0` serious/critical violations across desktop `1440px` and mobile `390px` in both Light and Dark themes).
