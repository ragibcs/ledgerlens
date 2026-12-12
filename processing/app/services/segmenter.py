from __future__ import annotations

import re

from app.schemas import DocumentSegment, ParsedPage

INVOICE_KEYWORDS = [
    r"\binvoice\b",
    r"\btax\s+invoice\b",
    r"\bcommercial\s+invoice\b",
    r"\binvoice\s*(no\.?|number|#)\b",
    r"\bdocument\s+id\b|\bref(?:erence)?\s*(?:#|:)",
    r"\bbill\s+to\b|\bship\s+to\b|\brecipient\s*:",
    r"\bsubtotal\b|\bsub-?total\b|\bnet\s+services\b|\bnet\s+amount\b|\bnetto\b",
    r"\btotal\s+due\b|\bamount\s+due\b|\bbalance\s+(?:due|payable)\b|\bamount\s+payable\b",
    r"\bvat\b|\bgst\b|\bsales\s+tax\b|\bmwst\b|\btva\b|\biva\b",
    r"\bunit\s*price\b|\bqty\b|\bquantity\b",
    r"\bpayment\s+terms\b|\bdue\s+date\b|\biban\b",
    r"\bstatement\s+of\s+services\b|\bdebit\s+note\b|\bcredit\s+note\b",
    # European / Multilingual indicators (German, French, Spanish, Bengali, Arabic)
    r"\brechnung\b|\bgesamtbetrag\b|\brechnungsnummer\b",
    r"\bfacture\b|\bmontant\s+total\b|\bfactura\b",
    r"চালান|ইনভয়েস|বিল\s*নং",
    r"মোট\s*টাকা|ভ্যাট",
    r"فاتورة|رقم\s*الفاتورة",
    r"المجموع|الإجمالي|ضريبة",
]

RECEIPT_KEYWORDS = [
    r"\breceipt\b",
    r"\bpos\s+receipt\b",
    r"\bcash\s+sale\b",
    r"\bthank\s+you\s+for\s+your\s+purchase\b",
    r"\bchange\s+due\b",
]

NON_INVOICE_HINTS = [
    r"\btable\s+of\s+contents\b",
    r"\bemployee\s+handbook\b",
    r"\bmeeting\s+minutes\b",
    r"\bprivacy\s+policy\b",
    r"\bcurriculum\s+vitae\b|\bresume\b",
]

INVOICE_HEADER_RE = re.compile(
    r"(?:^|\n)\s*(?:TAX\s+INVOICE|COMMERCIAL\s+INVOICE|INVOICE|RECHNUNG|FACTURE|STATEMENT\s+OF\s+SERVICES|FREIGHT\s+DEBIT\s+NOTE)\b"
    r".*?(?:INV[-\s#]*\w+|No\.?\s*[:#]?\s*[A-Z0-9-]+|Document\s+ID\s*[:#]?\s*[A-Z0-9-]+|Ref(?:erence)?\s*[:#]?\s*[A-Z0-9-]+)",
    re.IGNORECASE | re.DOTALL,
)


def classify_text(text: str, is_spreadsheet: bool = False) -> tuple[str, float]:
    """Fast deterministic document classifier supporting English, European, Bengali, and Arabic documents."""
    if not text or len(text.strip()) < 15:
        return "unknown", 0.0

    lower = text.lower()
    inv_hits = sum(1 for pat in INVOICE_KEYWORDS if re.search(pat, lower))
    receipt_hits = sum(1 for pat in RECEIPT_KEYWORDS if re.search(pat, lower))
    non_inv_hits = sum(1 for pat in NON_INVOICE_HINTS if re.search(pat, lower))

    if is_spreadsheet:
        if inv_hits >= 2:
            return "invoice", min(0.95, 0.65 + inv_hits * 0.06)
        return "spreadsheet", 0.85

    if (
        receipt_hits >= 1
        and inv_hits <= 2
        and non_inv_hits == 0
        and ("total" in lower or "subtotal" in lower)
    ):
        return "receipt", min(0.92, 0.72 + receipt_hits * 0.08)
    if inv_hits >= 3 and non_inv_hits == 0:
        return "invoice", min(0.99, 0.65 + inv_hits * 0.06)
    if inv_hits >= 2 and non_inv_hits == 0:
        return "invoice", min(0.88, 0.55 + inv_hits * 0.08)
    if inv_hits >= 2:
        return "invoice", min(0.82, 0.50 + inv_hits * 0.07)
    if non_inv_hits >= 1 or inv_hits == 0:
        return "non_invoice", 0.85
    return "unknown", 0.4


def segment_pages(pages: list[ParsedPage], is_spreadsheet: bool = False) -> list[DocumentSegment]:
    """Split a multi-page PDF into logical documents when new invoice headers begin."""
    if not pages:
        return []

    if is_spreadsheet or len(pages) == 1:
        combined = "\n\n".join(p.text for p in pages)
        doc_class, conf = classify_text(combined, is_spreadsheet=is_spreadsheet)
        return [
            DocumentSegment(
                segment_index=0,
                start_page=pages[0].page_no,
                end_page=pages[-1].page_no,
                document_class=doc_class,  # type: ignore[arg-type]
                classification_confidence=round(conf, 4),
                text=combined,
            )
        ]

    segments: list[list[ParsedPage]] = []
    current: list[ParsedPage] = [pages[0]]

    for page in pages[1:]:
        top_chunk = page.text[:500]
        starts_new = bool(INVOICE_HEADER_RE.search(top_chunk)) and bool(
            re.search(r"page\s+1\b", top_chunk, re.IGNORECASE)
            or re.search(
                r"invoice\s*(?:no\.?|number|#)|document\s+id|rechnungsnummer|ref\s*#",
                top_chunk,
                re.IGNORECASE,
            )
        )
        if starts_new:
            segments.append(current)
            current = [page]
        else:
            current.append(page)

    segments.append(current)

    result: list[DocumentSegment] = []
    for idx, seg_pages in enumerate(segments):
        text = "\n\n".join(p.text for p in seg_pages)
        doc_class, conf = classify_text(text, is_spreadsheet=False)
        result.append(
            DocumentSegment(
                segment_index=idx,
                start_page=seg_pages[0].page_no,
                end_page=seg_pages[-1].page_no,
                document_class=doc_class,  # type: ignore[arg-type]
                classification_confidence=round(conf, 4),
                text=text,
            )
        )
    return result
