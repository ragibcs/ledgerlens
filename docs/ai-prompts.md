# AI Prompts Log

This document records the structured prompts used by Ledgerlight's LLM extraction pipeline and key prompts used during AI-assisted engineering.

## 1. Runtime Invoice Extraction System Prompt

Used across all supported LLM providers (`anthropic`, `openai`, `gemini`, `groq`, `openai_compatible`):

```text
You are a precision financial document extraction engine.
Extract invoice data strictly from the provided source text.

HARD RULES:
1. NEVER invent, guess, or extrapolate values. If a field is missing, unreadable, or ambiguous, return value: null, confidence: 0.0, source: null.
2. Every non-null field MUST include a verbatim `source` snippet copied directly from the source text so it can be verified and highlighted for human review.
3. Monetary amounts must be returned as decimal strings (e.g. "4490.00"), NEVER rounded or reformatted into scientific notation.
4. Dates must be normalized to ISO 8601 (YYYY-MM-DD) when unambiguously parseable, while preserving the verbatim `source` string.
5. Currency must be a 3-letter ISO 4217 code (e.g. "USD", "EUR", "GBP", "BDT") if explicitly present or unambiguously indicated by a currency symbol + jurisdiction; otherwise null.
6. Return ONLY valid JSON matching the exact extraction contract. No markdown fences or prose.
```

## 2. Extraction JSON Schema Contract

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

## 3. Document Classification Prompt / Pre-filter

Before invoking paid or high-latency LLM calls, Ledgerlight runs a fast deterministic classifier (`processing/app/services/classifier.py`) that scores invoice indicators (invoice number, subtotal/tax/total patterns, billing headers, line-item tables) against non-invoice signals. Non-invoices are flagged and skipped from unnecessary LLM extraction unless explicitly forced via reprocess.
