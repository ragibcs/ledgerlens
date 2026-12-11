# Ledgerlight — Measured Evaluation Report

- **Dataset size**: 95 labeled documents (35 multi-layout digital PDFs across 3 in-template layouts, 15 held-out unseen-layout digital PDFs across 3 unseen layouts, 15 scanned/rotated/blurred PNG/JPG/TIFF images, 10 error-injected invoices, 10 CSV/XLSX spreadsheets, 5 non-invoices, 5 corrupted/malformed failure cases)
- **Extraction provider(s) measured**: `heuristic` (through bounded self-correcting verification harness)
- **OCR engine**: `tesseract 5.5.0`
- **Average processing time / doc (all 95 docs)**: `444.06 ms` (digital PDFs avg: `1.92 ms`, scanned OCR images avg: `2801.71 ms`)
- **p95 processing time / doc (all 95 docs)**: `3415.92 ms`
- **Pipeline completion rate (valid docs)**: `90/90 (100.0%)`
- **Malformed / corrupted failure catch rate**: `5/5 (100.0%)`
- **Validation catch rate on injected errors**: `10/10 (100.0%)`
- **Non-invoice classifier skip rate**: `5/5 (100.0%)`
- **Spreadsheet parse rate (CSV/XLSX)**: `10/10 (100.0%)`
- **Line-item count accuracy (35 in-template digital PDFs)**: `35/35 (100.0%)`
- **Scanned image OCR text recovery**: `15/15` (`100.0%`)

## Per-Field Accuracy, Precision & Recall — 35 In-Template Digital PDFs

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

## Per-Field Accuracy — 15 Held-Out Unseen-Layout Digital PDFs

| Field | Exact Match | Precision | Recall |
|---|---|---|---|
| `invoice_number` | 0.0% (0/15) | 0.0% | 0.0% |
| `invoice_date` | 33.3% (5/15) | 100.0% | 33.3% |
| `supplier_name` | 100.0% (15/15) | 100.0% | 100.0% |
| `customer_name` | 33.3% (5/15) | 100.0% | 33.3% |
| `subtotal` | 0.0% (0/15) | 0.0% | 0.0% |
| `tax` | 33.3% (5/15) | 100.0% | 33.3% |
| `total` | 0.0% (0/15) | 0.0% | 0.0% |
| `currency` | 100.0% (15/15) | 100.0% | 100.0% |

## Per-Field Accuracy — 15 Scanned / Rotated / Blurred Images (PNG/JPG/TIFF)

| Field | Exact Match | Precision | Recall |
|---|---|---|---|
| `invoice_number` | 46.7% (7/15) | 87.5% | 50.0% |
| `invoice_date` | 73.3% (11/15) | 100.0% | 73.3% |
| `supplier_name` | 86.7% (13/15) | 86.7% | 100.0% |
| `customer_name` | 33.3% (5/15) | 50.0% | 50.0% |
| `subtotal` | 80.0% (12/15) | 92.3% | 85.7% |
| `tax` | 66.7% (10/15) | 66.7% | 100.0% |
| `total` | 73.3% (11/15) | 91.7% | 78.6% |
| `currency` | 93.3% (14/15) | 100.0% | 93.3% |

## Retrieval Evaluation — 15 Labeled Queries (LL-Q03)

| Mode | nDCG@10 | Recall@10 |
|---|---|---|
| `keyword` | 1.0000 | 1.0000 |
| `semantic` (`local_hash`) | 0.5457 | 0.8667 |
| `hybrid` (RRF) | 0.8462 | 1.0000 |

## Honest Weak Spots & Known Limitations

1. **OCR Engine & Degraded Scans**: This run executed with `tesseract 5.5.0` (`15/15` scanned images produced non-empty OCR text). Rotated (`+4°`/`-6°`) and blurred 10px bitmap scans still suffer occasional single-character OCR errors (e.g., `6` vs `8` or misread supplier/customer names); the exact-Decimal validator catches arithmetic mismatches (`TOTAL_MISMATCH`) and routes those invoices to human review rather than silently approving them.
2. **Held-Out Unseen Layouts vs. Frontier LLMs**: The offline `heuristic` provider is deterministic and hits 100% on the 3 in-template digital layouts, but drops meaningfully on the 15 held-out unseen layouts (`DD.MM.YYYY`, European `1.234,50`, German/English labels, consulting/freight wording). For varied real-world vendor invoices in production, configure a real LLM (`ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`, or local Ollama via `OPENAI_COMPATIBLE_BASE_URL`) and rerun `python eval/run_eval.py --provider <name>`.
3. **Local Hash Embeddings**: Offline `local_hash` embeddings provide zero-dependency lexical + character-trigram similarity; configuring `EMBEDDING_PROVIDER=openai`, `gemini`, `openai_compatible`, or `sentence_transformers` (`multilingual-e5`) improves deep conceptual semantic search.
