# Ledgerlens V2.0 — Phase 1 Codebase Audit & Baseline Report

This audit was conducted directly against the source code, database migrations, automated test suites, and measured evaluation harness (`eval/run_eval.py`, `eval/report.md`) of **Ledgerlens v1.0.0**.

---

## 1. Existing Verified Functionality (Baseline v1.0.0)

| Subsystem | Verified Status | Evidence |
|---|---|---|
| **NestJS API & Workers (`backend/`)** | Working (21 suites / 84 Jest tests) | Magic-byte validation, BullMQ `FlowProducer` fan-out, 11-rule Decimal engine, AES-256-GCM settings, CSV/JSON export, Bulk Approve |
| **FastAPI Processing (`processing/`)** | Working (47/52 pytest when `.env` sets `INTERNAL_API_TOKEN`; 52/52 without `.env`) | PyMuPDF streaming parse, projection-profile deskew + Tesseract 5.5 OCR, 6 LLM providers, bounded self-correcting harness |
| **Next.js Frontend (`frontend/`)** | Working (16/16 Playwright + Light/Dark WCAG 2.2 AA axe) | Blueprint Light/Dark Glass-Neomorph UI, Guided Upload Studio, Source Pins, Settings, Onboarding Wizard |
| **95-Doc Docker Evaluation (`eval/report.md`)** | Measured baseline | 90/90 valid completion, 5/5 failure catch, 10/10 error catch, 15/15 OCR recovery, 35/35 in-template exact match |

---

## 2. Critical Bugs & Weaknesses Discovered (Before V2.0)

### A. AI Extraction & Grounding Weaknesses (Highest Priority)
1. **European Number Grounding Bug (`processing/app/services/verifier.py:106`)**: `_money_in_text()` uses `r"-?\d[\d,]*(?:\.\d+)?"` which **cannot match European formatted decimals** like `1.234,50`. Any LLM or heuristic extracting `1234.5000` from a European invoice is falsely rejected as ungrounded and wiped to `null`.
2. **European Dot Dates Unsupported (`verifier.py:26`)**: `DATE_FORMATS` omits `%d.%m.%Y` and `%Y.%m.%d`, causing dates like `14.05.2026` to fail normalization.
3. **Held-Out Unseen Layout Collapse (`eval/report.md`)**: Baseline offline extraction scores **0.0%** on `invoice_number`, `subtotal`, and `total`, and **33.3%** on `invoice_date`, `customer_name`, and `tax` across the 15 held-out unseen layouts (`Document ID`, `Ref #`, `Reference`, `Issued`, `Datum`, `Recipient`, `Net Services`, `Netto`, `MwSt`, `Balance Payable`, `Gesamtbetrag`, `Amount Payable`, narrative line items).
4. **Missing V2.0 Structured Fields**: `ExtractionContract`, LLM schemas, database, and UI lack `due_date`, `discount`, `supplier_address`, `customer_address`, and `payment_info`.
5. **Multilingual Classifier Gaps (`segmenter.py`)**: Missing European/multilingual invoice indicators (`rechnung`, `mwst`, `gesamtbetrag`, `facture`, `debit note`, `statement of services`, `balance payable`, `tva`, `iva`).

### B. OCR Engine Weaknesses (`processing/app/services/ocr.py` & `parsers.py`)
1. **No Automatic 90°/180°/270° Orientation Detection**: Sideways or upside-down scans fail without Tesseract OSD orientation correction.
2. **No CLAHE Local Contrast Enhancement**: Unevenly lit, faded, or low-contrast blurred scans drop to `33.3%–46.7%` accuracy on `customer_name` and `invoice_number`.
3. **Uncached Direct Image/TIFF OCR (`parsers.py:171,184`)**: `parse_image_or_tiff()` bypasses `_cached_ocr()`, re-OCRing identical uploaded images unnecessarily.
4. **No Pre-Extraction Unicode/OCR Text Normalization**: Smart quotes, ligatures, non-breaking spaces, and zero-width characters leak into field matching.

### C. Financial Validation & Cross-Document Verification Weaknesses
1. **Discount & Due Date Missing (`validation.engine.ts`)**: Grand-total check computes `subtotal + tax = total` without supporting legitimate `discount` (`subtotal - discount + tax = total`), and `due_date` plausibility (`due_date < invoice_date`) is not checked.
2. **Shallow Cross-Document Comparison (`validation.service.ts` + `validation.engine.ts`)**: `CROSS_DOC_MISMATCH` only compares `total` and `supplier` — missing `invoice_date`, `currency`, `subtotal`, `tax`, and `line_items` count/sum, and missing per-field structured diff metadata (`original_value`, `compared_value`, `difference`, `page_number`, `explanation`, `review_status`).

### D. Database, Search & API Gaps
1. **Missing Search Filters (`search.service.ts` + `search.controller.ts`)**: Lacks `currency`, `amount_min`, `amount_max`, and `validation_status` (`clean` | `needs_review` | `has_errors` | `approved`) filters.
2. **Missing Query Indexes**: No dedicated indexes on `extractions(currency)`, `extractions(total)`, `extractions(invoice_date)`, or `validation_issues(code, severity)`.
3. **Dashboard Financial Discrepancy & Accuracy Stats**: `/documents/stats/summary` does not expose aggregate discrepancy count, total discrepancy value, average confidence, or class distribution.

### E. Security, Access Control & Test Isolation Gaps
1. **Processing Test Isolation Bug (`processing/tests/test_api.py`, `test_failure_cases.py`)**: Tests fail with `401 Unauthorized` whenever a local `.env` sets `INTERNAL_API_TOKEN`.
2. **Multi-User Auth & RBAC**: v1.0.0 runs authless (`system@ledgerlight.local`); V2.0 requires optional/enforceable multi-user authentication (`AUTH_MODE=optional|required`), scrypt password hashing, HMAC-signed httpOnly cookies, `admin|reviewer|viewer` RBAC, and document ownership scoping while preserving backward compatibility when `AUTH_MODE=optional`.

### F. Evaluation Framework Gaps (`eval/run_eval.py`)
1. Missing **F1-score**, **Document Classification Accuracy**, per-category accuracy breakdown across all 7 categories, and Before-vs-After tracking.
