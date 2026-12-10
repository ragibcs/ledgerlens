# AI-Assisted Development Disclosure

In accordance with `agent.md` and `plan.md`, this file documents where AI coding assistance was used in building Ledgerlight.

## Scope of AI Assistance

- **Architecture & Scaffolding**: Repository structure, Docker Compose topology, PostgreSQL `NUMERIC(18,4)` schema, and OpenAPI DTO contracts.
- **Python Processing Service**: Multi-format parser (PyMuPDF, OpenCV + Tesseract OCR preprocessing, multi-frame TIFF, pandas/openpyxl/xlrd), document segmentation & classification, multi-provider LLM router (Anthropic Claude, OpenAI, Google Gemini, Groq, OpenAI-compatible endpoints, and deterministic heuristic fallback), source-text grounding verification, and pytest test suite.
- **NestJS Backend**: Modular REST API (`auth`, `documents`, `extraction`, `validation`, `search`, `jobs`), BullMQ fan-out/fan-in pipeline, exact `decimal.js` validation engine (all 11 validation codes including cross-document verification), SSE live progress events, and Jest/Supertest test suite.
- **Next.js Frontend**: Responsive Ledgerlight UI matching the exported design tokens (`docs/design/system.dc.html`) for Desktop (1440px) and Mobile (390px), including the signature numbered Source Pin viewer.
- **Evaluation Harness**: Synthetic + corrupted + spreadsheet benchmark generator and `eval/run_eval.py` computing real measured precision/recall, latency, and validation catch rates.

## Verification Policy

All metrics reported in `eval/report.md` and `README.md` are generated exclusively by running `eval/run_eval.py` and the automated test suites (`pytest`, `jest`, `next build`). No metrics are fabricated or estimated.
