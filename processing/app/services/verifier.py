from __future__ import annotations

import re
from datetime import datetime
from decimal import Decimal, InvalidOperation

from app.schemas import ExtractedField, ExtractionContract

ISO_CURRENCIES = {
    "USD", "EUR", "GBP", "BDT", "INR", "CAD", "AUD", "JPY", "CNY", "CHF",
    "SGD", "AED", "SAR", "SEK", "NOK", "DKK", "NZD", "HKD", "MYR", "THB",
    "PHP", "IDR", "KRW", "BRL", "MXN", "ZAR", "PLN", "TRY", "CZK", "ILS",
}

DATE_FORMATS = (
    "%Y-%m-%d",
    "%d-%m-%Y",
    "%m/%d/%Y",
    "%d/%m/%Y",
    "%d %b %Y",
    "%d %B %Y",
    "%b %d, %Y",
    "%B %d, %Y",
    "%Y/%m/%d",
)


def normalize_decimal_str(raw: str | None) -> str | None:
    """Strictly convert monetary string to canonical Decimal string (never float)."""
    if raw is None:
        return None
    cleaned = re.sub(r"[^\d.\-,]", "", str(raw).strip())
    if not cleaned:
        return None
    # Handle European decimal comma like "1.234,56"
    if "," in cleaned and "." in cleaned:
        if cleaned.rfind(",") > cleaned.rfind("."):
            cleaned = cleaned.replace(".", "").replace(",", ".")
        else:
            cleaned = cleaned.replace(",", "")
    elif "," in cleaned:
        parts = cleaned.split(",")
        if len(parts[-1]) == 2:
            cleaned = cleaned.replace(",", ".")
        else:
            cleaned = cleaned.replace(",", "")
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
    val = str(raw).strip()
    # Strip ordinal suffixes like 14th -> 14
    val = re.sub(r"(\d+)(st|nd|rd|th)\b", r"\1", val, flags=re.IGNORECASE)
    for fmt in DATE_FORMATS:
        try:
            return datetime.strptime(val, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    return val


def _collapse(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip().lower()


def _digits_only(text: str) -> str:
    return re.sub(r"[^0-9.]", "", text)


def _value_in_source(value: str, source_snippet: str | None, full_text: str, is_money: bool = False) -> bool:
    norm_full = _collapse(full_text)
    if source_snippet and _collapse(source_snippet) in norm_full:
        return True
    if _collapse(value) in norm_full:
        return True
    if is_money:
        # Compare decimal magnitude against numbers in source text
        try:
            target = Decimal(normalize_decimal_str(value) or "")
        except InvalidOperation:
            return False
        for match in re.findall(r"-?\d[\d,]*(?:\.\d+)?", full_text):
            cand = normalize_decimal_str(match)
            if cand is not None:
                try:
                    if Decimal(cand) == target:
                        return True
                except InvalidOperation:
                    continue
    return False


def verify_and_normalize_extraction(
    contract: ExtractionContract,
    source_text: str,
) -> tuple[ExtractionContract, list[str]]:
    """
    Enforce Hard Rule #1 & #2:
    - Never allow hallucinated values not grounded in the source text.
    - Normalize all money fields using Decimal.
    - Return list of unverified fields (nulled or downgraded).
    """
    unverified: list[str] = []

    money_fields = ("subtotal", "tax", "total")
    text_fields = ("invoice_number", "invoice_date", "supplier_name", "customer_name", "currency")

    for name in text_fields:
        field: ExtractedField = getattr(contract, name)
        if field.value is None or not str(field.value).strip():
            field.value = None
            field.confidence = 0.0
            field.source = None
            continue

        val = str(field.value).strip()
        if name == "invoice_date":
            normalized_date = normalize_date_str(val)
            grounded = _value_in_source(val, field.source, source_text) or (
                normalized_date is not None and _value_in_source(normalized_date, field.source, source_text)
            )
            if not grounded:
                unverified.append(name)
                field.value = None
                field.confidence = 0.0
                field.source = None
            else:
                field.value = normalized_date
        elif name == "currency":
            code = val.upper()
            if code in ISO_CURRENCIES:
                # Allow currency symbol grounding ($ -> USD, € -> EUR, £ -> GBP, ৳ -> BDT)
                sym_map = {"USD": "$", "EUR": "€", "GBP": "£", "BDT": "৳"}
                grounded = _value_in_source(code, field.source, source_text) or (
                    code in sym_map and sym_map[code] in source_text
                )
                if not grounded:
                    unverified.append(name)
                    field.value = None
                    field.confidence = 0.0
                    field.source = None
                else:
                    field.value = code
            else:
                # Keep raw currency so validation engine emits INVALID_CURRENCY
                field.value = val
        else:
            if not _value_in_source(val, field.source, source_text):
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
            # Keep invalid raw value if grounded so validator catches INVALID_NUMBER
            if not _value_in_source(str(field.value), field.source, source_text):
                unverified.append(name)
                field.value = None
                field.confidence = 0.0
                field.source = None
            continue

        if not _value_in_source(norm, field.source, source_text, is_money=True):
            unverified.append(name)
            field.value = None
            field.confidence = 0.0
            field.source = None
        else:
            field.value = norm

    # Normalize line items with Decimal
    verified_items = []
    for item in contract.line_items:
        item.quantity = normalize_decimal_str(item.quantity) if item.quantity is not None else None
        item.unit_price = normalize_decimal_str(item.unit_price) if item.unit_price is not None else None
        item.amount = normalize_decimal_str(item.amount) if item.amount is not None else None
        verified_items.append(item)
    contract.line_items = verified_items

    return contract, unverified
