# agent.md — Instructions for AI Coding Agents

This file tells any AI coding agent how to work on this repository. Read `plan.md` first.

## Project
AI-Powered Document Intelligence System: ingests PDF, JPG, PNG, TIFF, XLSX, XLS, CSV; extracts invoice data with OCR + LLM; validates; exposes REST API and a React/Next.js UI; supports keyword and semantic search.

## Stack
- Frontend: Next.js (App Router), TypeScript, Tailwind
- Backend: NestJS (Node.js), BullMQ + Redis
- Processing service: Python 3.11, FastAPI, PyMuPDF, Tesseract, OpenCV, pandas, openpyxl, xlrd
- DB: PostgreSQL; Vector DB: Qdrant
- LLM: Claude API (structured JSON output)
- Tests: Jest/Supertest, pytest, Playwright
- Run: Docker Compose

## Repo Layout
```
/
├── backend/            # NestJS API + BullMQ workers
│   ├── src/modules/    # auth, documents, extraction, validation, search, jobs
│   └── test/
├── processing/         # Python FastAPI service (parse, OCR)
│   ├── app/
│   └── tests/
├── frontend/           # Next.js UI
├── eval/               # labeled dataset, run_eval.py, report.md
├── docs/               # architecture, schema.sql, ai-prompts.md, ai-disclosure.md, design/
├── docker-compose.yml
├── plan.md
├── agent.md
└── README.md
```

## Hard Rules
1. **Never invent extracted values.** Missing or uncertain fields are `null` with a confidence score. Verify that an extracted value appears in the source text.
2. **Money is never a float.** Use `Decimal` in Python, `NUMERIC(18,4)` in Postgres, a decimal library in Node.
3. **No secrets in the repo.** Use `.env` (git-ignored) and commit `.env.example`.
4. **All time-consuming work (OCR, LLM, embeddings) runs in background jobs**, never in the request cycle.
5. **Validate file type by magic bytes**, not extension. Enforce size limits. Sanitize filenames.
6. **Parameterized queries only.** Validate every request body with DTOs.
7. **Corrections are audited**: store old value, new value, user, timestamp.
8. **Failed jobs must be reprocessable** and keep their error and history.
9. **Do not report fake metrics.** Evaluation numbers must come from actually running `eval/run_eval.py`.

## Conventions
- TypeScript strict mode; ESLint + Prettier. Python: ruff + ruff format + mypy, type hints.
- Conventional commits (`feat:`, `fix:`, `test:`, `docs:`, `chore:`), small focused commits.
- One module per concern; no business logic in controllers.
- API errors use a consistent shape: `{ "error": { "code", "message", "details" } }`.
- Config via environment variables; one config module per service.
- Log with structured JSON; include `document_id` and `job_id`.

## Extraction Output Contract
```json
{
  "invoice_number": {"value": null, "confidence": 0.0, "source": null},
  "invoice_date":   {"value": null, "confidence": 0.0, "source": null},
  "supplier_name":  {"value": null, "confidence": 0.0, "source": null},
  "customer_name":  {"value": null, "confidence": 0.0, "source": null},
  "subtotal":       {"value": null, "confidence": 0.0, "source": null},
  "tax":            {"value": null, "confidence": 0.0, "source": null},
  "total":          {"value": null, "confidence": 0.0, "source": null},
  "currency":       {"value": null, "confidence": 0.0, "source": null},
  "line_items": [
    {"description": null, "quantity": null, "unit_price": null, "amount": null, "confidence": 0.0}
  ]
}
```

## Validation Codes
`MISSING_FIELD`, `INVALID_NUMBER`, `LINE_TOTAL_MISMATCH`, `SUBTOTAL_MISMATCH`, `TOTAL_MISMATCH`, `DUPLICATE_INVOICE`, `DUPLICATE_FILE`, `INVALID_DATE`, `INVALID_CURRENCY`, `CROSS_DOC_MISMATCH`, `LOW_CONFIDENCE`. Any `error` severity or low confidence sets `needs_review = true`.

## Definition of Done (per task)
- Code compiles and lints clean.
- Tests written and passing for the new behavior, including at least one failure case.
- API change reflected in OpenAPI docs and README.
- No new secrets or hard-coded paths.
- Docs updated (`docs/`, `plan.md` checklist).

## Workflow for Agents
1. Read `plan.md` and the relevant module before editing.
2. Build vertical slices (upload → extract → validate → view) before polishing.
3. Run the tests before declaring work finished; report what actually ran.
4. Keep a log of prompts used and where AI assisted in `docs/ai-prompts.md` and `docs/ai-disclosure.md`.
5. Ask before adding a new dependency or changing the stack.

## Commands
```bash
docker compose up --build          # run everything
cd backend && npm test             # backend tests
cd processing && pytest            # processing tests
cd frontend && npm run dev         # UI
python eval/run_eval.py            # measured evaluation
```

## Design Source of Truth
UI follows the Figma file for Desktop (1440) and Mobile (390). Link is kept in `docs/design/README.md`. Use the design tokens (colors, type, spacing) instead of ad-hoc values.
