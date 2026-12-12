# Changelog

All notable changes to **Ledgerlens** are documented in this file.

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
