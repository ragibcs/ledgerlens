# Ledgerlight — Measured Evaluation Report

- **Dataset size**: 80 labeled documents (35 multi-layout digital PDFs across 3 templates, 15 scanned/rotated/blurred PNG/JPG/TIFF images, 10 error-injected invoices, 10 CSV/XLSX spreadsheets, 5 non-invoices, 5 corrupted/malformed failure cases)
- **Extraction provider(s) measured**: heuristic
- **Average processing time / doc**: `96.11 ms`
- **p95 processing time / doc**: `534.39 ms`
- **Pipeline completion rate (valid docs)**: `75/75 (100.0%)`
- **Malformed / corrupted failure catch rate**: `5/5 (100.0%)`
- **Validation catch rate on injected errors**: `10/10 (100.0%)`
- **Non-invoice classifier skip rate**: `5/5 (100.0%)`
- **Spreadsheet parse rate (CSV/XLSX)**: `10/10 (100.0%)`
- **Line-item count accuracy (35 multi-layout digital PDFs)**: `35/35 (100.0%)`
- **Scanned image OCR text recovery**: `0/15` (host Tesseract binary not installed locally; preinstalled in Docker image)

## Per-Field Accuracy, Precision & Recall (35 Multi-Layout Digital PDFs)

| Field | Exact Match | Precision | Recall |
|---|---|---|---|
| `invoice_number` | 100.0% (35/35) | 100.0% | 100.0% |
| `invoice_date` | 100.0% (35/35) | 100.0% | 100.0% |
| `supplier_name` | 100.0% (35/35) | 100.0% | 100.0% |
| `customer_name` | 100.0% (35/35) | 100.0% | 100.0% |
| `subtotal` | 100.0% (35/35) | 100.0% | 100.0% |
| `tax` | 100.0% (35/35) | 100.0% | 100.0% |
| `total` | 100.0% (35/35) | 100.0% | 100.0% |
| `currency` | 100.0% (35/35) | 100.0% | 100.0% |

## Per-Field Accuracy on Scanned / Rotated / Blurred Images (15 PNG/JPG/TIFF)

| Field | Exact Match | Precision | Recall |
|---|---|---|---|
| `invoice_number` | 0.0% (0/15) | 0.0% | 0.0% |
| `invoice_date` | 0.0% (0/15) | 0.0% | 0.0% |
| `supplier_name` | 0.0% (0/15) | 0.0% | 0.0% |
| `customer_name` | 0.0% (0/15) | 0.0% | 0.0% |
| `subtotal` | 0.0% (0/15) | 0.0% | 0.0% |
| `tax` | 0.0% (0/15) | 0.0% | 0.0% |
| `total` | 0.0% (0/15) | 0.0% | 0.0% |
| `currency` | 0.0% (0/15) | 0.0% | 0.0% |

## Retrieval Evaluation — 15 Labeled Queries (LL-Q03)

| Mode | nDCG@10 | Recall@10 |
|---|---|---|
| `keyword` | 1.0000 | 1.0000 |
| `semantic` (`local_hash`) | 0.5457 | 0.8667 |
| `hybrid` (RRF) | 0.8462 | 1.0000 |

## Honest Weak Spots & Known Limitations

1. **Host Tesseract OCR vs. Docker**: On bare metal without the `tesseract` binary installed, scanned images gracefully degrade to empty text (`0/15` OCR recovery) and are routed to `needs_review = true` via `MISSING_FIELD`. Inside `docker compose up --build`, `tesseract-ocr` is preinstalled in `processing/Dockerfile`.
2. **Heuristic Fallback vs. Frontier LLMs**: This offline CI run measured the deterministic `heuristic` provider across 3 invoice templates. For arbitrary real-world vendor layouts, handwritten notes, or multilingual invoices, configure `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`, or local Ollama (`OPENAI_COMPATIBLE_BASE_URL`) and run `python eval/run_eval.py --provider gemini`.
3. **Local Hash Embeddings**: Offline `local_hash` embeddings provide zero-dependency lexical + character-trigram similarity; configuring `EMBEDDING_PROVIDER=openai`, `gemini`, `openai_compatible`, or `sentence_transformers` (`multilingual-e5`) improves deep conceptual semantic search.
