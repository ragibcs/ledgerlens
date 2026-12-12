# Ledgerlens V2.0 — Measured Evaluation Report

- **Dataset size**: 95 labeled documents (35 multi-layout digital PDFs across 3 in-template layouts, 15 held-out unseen-layout digital PDFs across 3 unseen layouts, 15 scanned/rotated/blurred PNG/JPG/TIFF images, 10 error-injected invoices, 10 CSV/XLSX spreadsheets, 5 non-invoices, 5 corrupted/malformed failure cases)
- **Extraction provider(s) measured**: `heuristic` (through bounded self-correcting verification harness)
- **OCR engine**: `tesseract 5.5.0`
- **Average processing time / doc (all 95 docs)**: `577.11 ms` (digital PDFs avg: `2.81 ms`, scanned OCR images avg: `3638.43 ms`)
- **p95 processing time / doc (all 95 docs)**: `4680.16 ms`
- **Pipeline completion rate (valid docs)**: `90/90 (100.0%)` · **Failure rate**: `0.0%`
- **Document classification accuracy**: `79/80 (98.8%)`
- **Malformed / corrupted failure catch rate**: `5/5 (100.0%)`
- **Validation catch rate on injected errors**: `10/10 (100.0%)`
- **Non-invoice classifier skip rate**: `5/5 (100.0%)`
- **Spreadsheet parse rate (CSV/XLSX)**: `10/10 (100.0%)`
- **Line-item count accuracy (35 in-template digital PDFs)**: `35/35 (100.0%)`
- **Line-item count accuracy (15 held-out unseen PDFs)**: `15/15 (100.0%)`
- **Line-item count accuracy (15 scanned images)**: `14/15 (93.3%)`
- **Scanned image OCR text recovery**: `15/15` (`100.0%`)

## Per-Field Accuracy, Precision, Recall & F1 — 35 In-Template Digital PDFs

| Field | Exact Match | Precision | Recall | F1-Score |
|---|---|---|---|---|
| `invoice_number` | 100.0% (35/35) | 100.0% | 100.0% | 100.0% |
| `invoice_date` | 100.0% (35/35) | 100.0% | 100.0% | 100.0% |
| `supplier_name` | 100.0% (35/35) | 100.0% | 100.0% | 100.0% |
| `customer_name` | 100.0% (35/35) | 100.0% | 100.0% | 100.0% |
| `subtotal` | 100.0% (35/35) | 100.0% | 100.0% | 100.0% |
| `tax` | 100.0% (35/35) | 100.0% | 100.0% | 100.0% |
| `total` | 100.0% (35/35) | 100.0% | 100.0% | 100.0% |
| `currency` | 100.0% (35/35) | 100.0% | 100.0% | 100.0% |

## Per-Field Accuracy, Precision, Recall & F1 — 15 Held-Out Unseen-Layout Digital PDFs

| Field | Exact Match | Precision | Recall | F1-Score |
|---|---|---|---|---|
| `invoice_number` | 100.0% (15/15) | 100.0% | 100.0% | 100.0% |
| `invoice_date` | 100.0% (15/15) | 100.0% | 100.0% | 100.0% |
| `supplier_name` | 100.0% (15/15) | 100.0% | 100.0% | 100.0% |
| `customer_name` | 100.0% (15/15) | 100.0% | 100.0% | 100.0% |
| `subtotal` | 100.0% (15/15) | 100.0% | 100.0% | 100.0% |
| `tax` | 100.0% (15/15) | 100.0% | 100.0% | 100.0% |
| `total` | 100.0% (15/15) | 100.0% | 100.0% | 100.0% |
| `currency` | 100.0% (15/15) | 100.0% | 100.0% | 100.0% |

## Per-Field Accuracy, Precision, Recall & F1 — 15 Scanned / Rotated / Blurred Images (PNG/JPG/TIFF)

| Field | Exact Match | Precision | Recall | F1-Score |
|---|---|---|---|---|
| `invoice_number` | 46.7% (7/15) | 87.5% | 50.0% | 63.6% |
| `invoice_date` | 66.7% (10/15) | 100.0% | 66.7% | 80.0% |
| `supplier_name` | 86.7% (13/15) | 86.7% | 100.0% | 92.9% |
| `customer_name` | 33.3% (5/15) | 50.0% | 50.0% | 50.0% |
| `subtotal` | 73.3% (11/15) | 84.6% | 84.6% | 84.6% |
| `tax` | 66.7% (10/15) | 66.7% | 100.0% | 80.0% |
| `total` | 73.3% (11/15) | 91.7% | 78.6% | 84.6% |
| `currency` | 93.3% (14/15) | 100.0% | 93.3% | 96.6% |

## Retrieval Evaluation — 15 Labeled Queries (LL-Q03)

| Mode | nDCG@10 | Recall@10 |
|---|---|---|
| `keyword` | 1.0000 | 1.0000 |
| `semantic` (`local_hash`) | 0.5457 | 0.8667 |
| `hybrid` (RRF) | 0.8462 | 1.0000 |

## Honest Weak Spots & Known Limitations

1. **OCR Engine & Degraded Scans**: This run executed with `tesseract 5.5.0` (`15/15` scanned images produced non-empty OCR text) using OSD auto-orientation, projection-profile deskew, CLAHE local contrast enhancement, and multi-pass OCR. Heavily blurred low-DPI bitmap scans can still produce single-character OCR errors; the exact-Decimal validator flags arithmetic mismatches (`TOTAL_MISMATCH`) and routes those invoices to human review rather than silently approving them.
2. **Offline Heuristic V2 vs. Frontier LLMs**: The V2 context-aware offline extractor now generalizes across European `DD.MM.YYYY` dates, `1.234,50` decimals, multilingual labels (`Rechnung`/`Netto`/`MwSt`/`Gesamtbetrag`), consulting statements, and freight debit notes. For arbitrary unstructured vendor layouts in production, configure a frontier LLM in `/settings` (`Gemini`, `Claude`, `OpenAI`, `Groq`, or local `Ollama`) and rerun `python eval/run_eval.py --provider <name>`.
3. **Local Hash Embeddings**: Offline `local_hash` embeddings provide zero-dependency lexical + character-trigram similarity; configuring `EMBEDDING_PROVIDER=openai`, `gemini`, or `openai_compatible` improves deep conceptual semantic search.
