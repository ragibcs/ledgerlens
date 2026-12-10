# Ledgerlight — Measured Evaluation Report

- **Dataset size**: 60 labeled documents (35 clean PDFs, 10 error-injected invoices, 5 XLSX/CSV spreadsheets, 5 non-invoices, 5 corrupted/malformed failure cases)
- **Extraction provider(s) measured**: heuristic
- **Average processing time / doc**: `2.15 ms`
- **p95 processing time / doc**: `4.03 ms`
- **Pipeline success rate (valid docs)**: `55/55 (100.0%)`
- **Malformed / corrupted failure catch rate**: `5/5 (100.0%)`
- **Validation catch rate on injected errors**: `10/10 (100.0%)`
- **Non-invoice classifier skip rate**: `5/5 (100.0%)`
- **Spreadsheet parse rate (CSV/XLSX)**: `5/5 (100.0%)`
- **Line-item count accuracy (clean PDFs)**: `35/35 (100.0%)`

## Per-Field Accuracy, Precision & Recall (35 Clean PDFs)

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

## Honest Weak Spots & Known Limitations

1. **Heuristic vs. Frontier LLM on Irregular Layouts**: This offline benchmark ran with the deterministic `heuristic` fallback because no live LLM API key was configured in the CI environment. Irregular multi-column invoices, handwritten notes, or non-English scans require configuring a frontier LLM provider (`anthropic`, `openai`, `gemini`, `groq`, or a local `openai_compatible` Qwen/Llama model).
2. **OCR Dependency on Host Binary**: Scanned PDFs and images invoke Tesseract via `pytesseract` after OpenCV deskewing/denoising. In Docker (`processing/Dockerfile`), `tesseract-ocr` is preinstalled; on bare metal without `tesseract`, OCR degrades gracefully to empty text and triggers `MISSING_FIELD` / `needs_review = true`.
3. **Local Hash Embeddings**: Offline `local_hash` embeddings provide fast lexical + character-trigram similarity with zero external model download, whereas configuring `EMBEDDING_PROVIDER=openai` or `gemini` improves deep conceptual semantic recall.
