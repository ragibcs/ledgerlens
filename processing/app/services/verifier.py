from __future__ import annotations

import json
import re
import unicodedata
from datetime import datetime
from decimal import Decimal, InvalidOperation
from pathlib import Path

from app.schemas import ExtractedField, ExtractionContract, LineItemContract


def _load_iso4217() -> set[str]:
    candidates = [
        Path(__file__).resolve().parent / "iso4217.json",
        Path(__file__).resolve().parents[3] / "shared" / "iso4217.json",
    ]
    for p in candidates:
        if p.exists():
            data = json.loads(p.read_text(encoding="utf-8"))
            return set(data.keys())
    return {"USD", "EUR", "GBP", "BDT", "INR", "CAD", "AUD", "JPY", "CNY", "CHF"}


ISO_CURRENCIES: set[str] = _load_iso4217()

DATE_FORMATS = (
    "%Y-%m-%d",
    "%d.%m.%Y",
    "%Y.%m.%d",
    "%d-%m-%Y",
    "%m/%d/%Y",
    "%d/%m/%Y",
    "%d %b %Y",
    "%d %B %Y",
    "%b %d, %Y",
    "%B %d, %Y",
    "%b %d %Y",
    "%B %d %Y",
    "%Y/%m/%d",
)

AMBIGUOUS_NUMERIC_DATE_RE = re.compile(r"^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$")

# Matches US (1,234.50), European (1.234,50), space-grouped (1 234,50), and plain decimals (480.00 / 480,00)
MONEY_TOKEN_RE = re.compile(r"-?\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,4})?|-?\d+(?:[.,]\d{1,4})?")


def normalize_document_text(text: str) -> str:
    """Normalize Unicode ligatures, NBSP, smart dashes/quotes, and zero-width characters."""
    if not text:
        return ""
    out = unicodedata.normalize("NFKC", text)
    out = (
        out.replace("\u00a0", " ")
        .replace("\u200b", "")
        .replace("\ufeff", "")
        .replace("\u2013", "-")
        .replace("\u2014", "-")
        .replace("\u2018", "'")
        .replace("\u2019", "'")
        .replace("\u201c", '"')
        .replace("\u201d", '"')
    )
    return out


def is_ambiguous_date(raw: str | None) -> bool:
    """Return True when a slash/hyphen numeric date like 03/04/2025 could be either DD/MM/YYYY or MM/DD/YYYY."""
    if not raw:
        return False
    m = AMBIGUOUS_NUMERIC_DATE_RE.match(str(raw).strip())
    if not m:
        return False
    a, b = int(m.group(1)), int(m.group(2))
    return 1 <= a <= 12 and 1 <= b <= 12 and a != b


def normalize_decimal_str(raw: str | None) -> str | None:
    """Strictly convert monetary string (US or European format) to canonical Decimal string (never float)."""
    if raw is None:
        return None
    s = str(raw).strip()
    # Handle European space-grouped thousands like "1 234,50"
    s = re.sub(r"(?<=\d)\s+(?=\d{3}\b)", "", s)
    cleaned = re.sub(r"[^\d.\-,]", "", s)
    if not cleaned:
        return None
    if "," in cleaned and "." in cleaned:
        if cleaned.rfind(",") > cleaned.rfind("."):
            # European format: 1.234,50
            cleaned = cleaned.replace(".", "").replace(",", ".")
        else:
            # US/UK format: 1,234.50
            cleaned = cleaned.replace(",", "")
    elif "," in cleaned:
        parts = cleaned.split(",")
        if len(parts) == 2 and len(parts[-1]) in (1, 2, 4):
            # European decimal comma (e.g. 480,50 or 12,5)
            cleaned = cleaned.replace(",", ".")
        else:
            cleaned = cleaned.replace(",", "")
    elif cleaned.count(".") > 1:
        # Multiple dots as European thousands separators (e.g. 1.234.567)
        cleaned = cleaned.replace(".", "")
    try:
        dec = Decimal(cleaned)
        if not dec.is_finite():
            return None
        return format(dec.quantize(Decimal("0.0001")), "f")
    except InvalidOperation:
        return None


def normalize_date_str(raw: str | None) -> str | None:
    if not raw:
        return None
    val = normalize_document_text(str(raw)).strip()
    if is_ambiguous_date(val):
        # Never silently guess US vs EU order on ambiguous slash/hyphen numeric dates
        return val
    val_clean = re.sub(r"(\d+)(st|nd|rd|th)\b", r"\1", val, flags=re.IGNORECASE)
    for fmt in DATE_FORMATS:
        try:
            parsed = datetime.strptime(val_clean, fmt)
            if 1900 <= parsed.year <= 2100:
                return parsed.strftime("%Y-%m-%d")
        except ValueError:
            continue
    return None


def _collapse(text: str) -> str:
    return re.sub(r"\s+", " ", normalize_document_text(text)).strip().lower()


def _money_in_text(target_decimal: str, haystack: str) -> bool:
    try:
        target = Decimal(target_decimal)
    except InvalidOperation:
        return False
    norm_haystack = normalize_document_text(haystack)
    for match in MONEY_TOKEN_RE.findall(norm_haystack):
        cand = normalize_decimal_str(match)
        if cand is not None:
            try:
                if Decimal(cand) == target:
                    return True
            except InvalidOperation:
                continue
    return False


def _token_in_text(value: str, haystack: str, min_len: int = 2) -> bool:
    v = _collapse(value)
    if len(v) < min_len:
        return False
    h = _collapse(haystack)
    if len(v) <= 4:
        return bool(re.search(rf"(?<![a-z0-9]){re.escape(v)}(?![a-z0-9])", h))
    return v in h


def _is_grounded(
    value: str, source_snippet: str | None, full_text: str, is_money: bool = False
) -> bool:
    """
    Strict Grounding:
    1. If a source_snippet is provided, it MUST exist in full_text AND contain the value.
    2. If no snippet is provided, the value itself MUST match in full_text with boundary/min-length rules.
    """
    norm_full = _collapse(full_text)
    if source_snippet and source_snippet.strip():
        norm_snip = _collapse(source_snippet)
        if norm_snip not in norm_full:
            return False
        if is_money:
            return _money_in_text(value, source_snippet)
        return _token_in_text(value, source_snippet, min_len=2)

    if is_money:
        return _money_in_text(value, full_text)
    return _token_in_text(value, full_text, min_len=2)


def calibrate_confidence(
    base_conf: float,
    grounded: bool,
    ocr_conf: float = 1.0,
    math_consistent: bool = True,
) -> float:
    """
    Calibrate final field confidence from extractor score, grounding verification,
    OCR confidence, and arithmetic cross-check agreement.
    """
    if not grounded:
        return 0.0
    score = max(0.0, min(1.0, float(base_conf)))
    score *= max(0.25, min(1.0, float(ocr_conf)))
    if not math_consistent:
        score = min(score, 0.58)
    return round(score, 4)


def verify_and_normalize_extraction(
    contract: ExtractionContract,
    source_text: str,
    ocr_confidence: float = 1.0,
) -> tuple[ExtractionContract, list[str]]:
    """
    Enforce strict grounding and exact-Decimal invariants across all V2.0 fields:
    - Never allow hallucinated values not strictly grounded in both snippet and source_text.
    - Support European decimals (1.234,50) and dot dates (DD.MM.YYYY).
    - Reject single-character IDs, ungrounded bogus currencies, and hallucinated line items.
    - Flag ambiguous slash/hyphen numeric dates (e.g. 03/04/2025) with low confidence.
    - Normalize all money fields using Decimal.
    """
    unverified: list[str] = []

    money_fields = ("subtotal", "discount", "tax", "total")
    date_fields = ("invoice_date", "due_date")
    text_fields = (
        "invoice_number",
        "supplier_name",
        "supplier_address",
        "customer_name",
        "customer_address",
        "currency",
        "payment_info",
    )

    for name in date_fields:
        field: ExtractedField = getattr(contract, name)
        if field.value is None or not str(field.value).strip():
            field.value = None
            field.confidence = 0.0
            field.source = None
            continue
        val = str(field.value).strip()
        raw_for_ambiguity = field.source or val
        ambiguous = is_ambiguous_date(raw_for_ambiguity) or is_ambiguous_date(val)
        normalized_date = normalize_date_str(val)
        snip_ok = bool(field.source and _collapse(field.source) in _collapse(source_text))
        val_ok = _token_in_text(val, source_text, min_len=6) or (
            normalized_date is not None and _token_in_text(normalized_date, source_text, min_len=6)
        )
        if not (snip_ok or val_ok):
            unverified.append(name)
            field.value = None
            field.confidence = 0.0
            field.source = None
        elif ambiguous:
            field.value = val
            field.confidence = min(field.confidence, 0.45)
        elif normalized_date is None:
            field.source = field.source or val
            field.value = None
            field.confidence = min(field.confidence, 0.35)
        else:
            field.value = normalized_date

    for name in text_fields:
        field = getattr(contract, name)
        if field.value is None or not str(field.value).strip():
            field.value = None
            field.confidence = 0.0
            field.source = None
            continue

        val = str(field.value).strip()
        if name == "currency":
            code = val.upper()
            if code in ISO_CURRENCIES:
                sym_map = {"EUR": "€", "GBP": "£", "BDT": "৳", "INR": "₹", "JPY": "¥"}
                code_grounded = _is_grounded(code, field.source, source_text)
                sym_grounded = code in sym_map and sym_map[code] in source_text
                usd_dollar_only = (
                    code == "USD"
                    and "$" in source_text
                    and not re.search(r"\b(CAD|AUD|SGD|HKD|NZD)\b", source_text)
                )
                if not (code_grounded or sym_grounded or usd_dollar_only):
                    unverified.append(name)
                    field.value = None
                    field.confidence = 0.0
                    field.source = None
                else:
                    field.value = code
            else:
                if not _is_grounded(val, field.source, source_text):
                    unverified.append(name)
                    field.value = None
                    field.confidence = 0.0
                    field.source = None
                else:
                    field.value = val
        else:
            if not _is_grounded(val, field.source, source_text):
                unverified.append(name)
                field.value = None
                field.confidence = 0.0
                field.source = None

    for name in money_fields:
        field = getattr(contract, name)
        if field.value is None or not str(field.value).strip():
            field.value = None
            field.confidence = 0.0
            field.source = None
            continue

        norm = normalize_decimal_str(str(field.value))
        if norm is None:
            if not _is_grounded(str(field.value), field.source, source_text):
                unverified.append(name)
                field.value = None
                field.confidence = 0.0
                field.source = None
            continue

        if not _is_grounded(norm, field.source, source_text, is_money=True):
            unverified.append(name)
            field.value = None
            field.confidence = 0.0
            field.source = None
        else:
            field.value = norm

    # Ground every line item — drop hallucinated rows whose description & amount are absent from source_text
    verified_items: list[LineItemContract] = []
    for idx, item in enumerate(contract.line_items):
        item.quantity = normalize_decimal_str(item.quantity) if item.quantity is not None else None
        item.unit_price = (
            normalize_decimal_str(item.unit_price) if item.unit_price is not None else None
        )
        item.amount = normalize_decimal_str(item.amount) if item.amount is not None else None

        desc_grounded = bool(
            item.description and _token_in_text(item.description, source_text, min_len=3)
        )
        amt_grounded = bool(item.amount and _money_in_text(item.amount, source_text))
        if not (desc_grounded or amt_grounded):
            unverified.append(f"line_items[{idx}]")
            continue
        verified_items.append(item)
    contract.line_items = verified_items

    return contract, unverified
