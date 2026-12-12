from __future__ import annotations

import json
import logging
from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation

from app.config import Settings
from app.schemas import ExtractionContract
from app.services.llm_providers import extract_with_router
from app.services.verifier import (
    _money_in_text,
    calibrate_confidence,
    verify_and_normalize_extraction,
)

logger = logging.getLogger(__name__)

REQUIRED_FIELDS = ("invoice_number", "invoice_date", "supplier_name", "total", "currency")
ALL_SCALAR_FIELDS = (
    "invoice_number",
    "invoice_date",
    "due_date",
    "supplier_name",
    "supplier_address",
    "customer_name",
    "customer_address",
    "subtotal",
    "discount",
    "tax",
    "total",
    "currency",
    "payment_info",
)


@dataclass
class HarnessOutcome:
    contract: ExtractionContract
    provider_used: str
    model_used: str
    unverified_fields: list[str]
    harness_attempts: int = 1
    harness_corrections: list[str] = field(default_factory=list)
    math_consistent: bool = True


def _to_dec(raw: str | None) -> Decimal | None:
    if raw is None or not str(raw).strip():
        return None
    try:
        d = Decimal(str(raw).strip())
        return d if d.is_finite() else None
    except InvalidOperation:
        return None


def check_deterministic_invariants(
    contract: ExtractionContract,
    tolerance: Decimal = Decimal("0.02"),
) -> tuple[list[str], bool]:
    """
    Exact-Decimal deterministic accounting gatekeeper (never uses float).
    Returns (error_messages, math_consistent).
    """
    errors: list[str] = []
    math_ok = True

    for fname in REQUIRED_FIELDS:
        f = getattr(contract, fname)
        if not f.value or not str(f.value).strip():
            errors.append(f"MISSING_FIELD: '{fname}' is null or empty.")

    sub = _to_dec(contract.subtotal.value)
    tax = _to_dec(contract.tax.value)
    tot = _to_dec(contract.total.value)

    if tot is not None and tot < Decimal("0"):
        errors.append(f"NEGATIVE_TOTAL: total ({tot}) is negative.")
        math_ok = False

    # Line-item arithmetic: qty * unit_price == amount
    line_sum = Decimal("0")
    line_amounts_counted = 0
    for idx, li in enumerate(contract.line_items):
        q = _to_dec(li.quantity)
        u = _to_dec(li.unit_price)
        a = _to_dec(li.amount)
        if q is not None and u is not None and a is not None:
            expected_amt = q * u
            if abs(expected_amt - a) > tolerance:
                errors.append(
                    f"LINE_TOTAL_MISMATCH: line_items[{idx}] qty({q}) * unit_price({u}) = {expected_amt} != amount({a})."
                )
                math_ok = False
        if a is not None:
            line_sum += a
            line_amounts_counted += 1

    # Sum of line items == subtotal
    if line_amounts_counted > 0 and sub is not None and abs(line_sum - sub) > tolerance:
        errors.append(
            f"SUBTOTAL_MISMATCH: sum(line_items) = {line_sum} != extracted subtotal ({sub})."
        )
        math_ok = False

    # Subtotal - discount + tax == total
    disc = _to_dec(contract.discount.value)
    if sub is not None and tot is not None:
        effective_disc = disc if disc is not None else Decimal("0")
        effective_tax = tax if tax is not None else Decimal("0")
        expected_total = sub - effective_disc + effective_tax
        if abs(expected_total - tot) > tolerance:
            errors.append(
                f"TOTAL_MISMATCH: subtotal ({sub}) - discount ({effective_disc}) + tax ({effective_tax}) = {expected_total} != total ({tot})."
            )
            math_ok = False

    return errors, math_ok


def reconcile_grounded_missing_totals(
    contract: ExtractionContract,
    source_text: str,
) -> list[str]:
    """
    Strictly grounded deterministic recovery: if one of (subtotal, tax, total) was missed,
    check if the exact Decimal arithmetic value appears verbatim in source_text.
    NEVER invents values absent from source_text.
    """
    recovered: list[str] = []
    sub = _to_dec(contract.subtotal.value)
    tax = _to_dec(contract.tax.value)
    tot = _to_dec(contract.total.value)

    if sub is None and tot is not None and tax is not None:
        cand = (tot - tax).quantize(Decimal("0.0001"))
        cand_str = format(cand, "f")
        if cand >= Decimal("0") and _money_in_text(cand_str, source_text):
            contract.subtotal.value = cand_str
            contract.subtotal.confidence = 0.85
            contract.subtotal.source = format(cand.quantize(Decimal("0.01")), "f")
            recovered.append(f"grounded_subtotal={cand_str}")
    elif tax is None and tot is not None and sub is not None:
        cand = (tot - sub).quantize(Decimal("0.0001"))
        cand_str = format(cand, "f")
        if cand >= Decimal("0") and _money_in_text(cand_str, source_text):
            contract.tax.value = cand_str
            contract.tax.confidence = 0.85
            contract.tax.source = format(cand.quantize(Decimal("0.01")), "f")
            recovered.append(f"grounded_tax={cand_str}")
    elif tot is None and sub is not None and tax is not None:
        cand = (sub + tax).quantize(Decimal("0.0001"))
        cand_str = format(cand, "f")
        if cand >= Decimal("0") and _money_in_text(cand_str, source_text):
            contract.total.value = cand_str
            contract.total.confidence = 0.85
            contract.total.source = format(cand.quantize(Decimal("0.01")), "f")
            recovered.append(f"grounded_total={cand_str}")

    return recovered


def _calibrate_all_fields(
    contract: ExtractionContract,
    ocr_confidence: float,
    math_consistent: bool,
) -> None:
    for fname in ALL_SCALAR_FIELDS:
        f = getattr(contract, fname)
        if f.value is not None:
            f.confidence = calibrate_confidence(
                base_conf=f.confidence,
                grounded=True,
                ocr_conf=ocr_confidence,
                math_consistent=math_consistent,
            )


def _build_correction_input(
    original_text: str,
    prev_contract: ExtractionContract,
    errors: list[str],
    unverified: list[str],
) -> str:
    feedback_lines = list(errors)
    if unverified:
        feedback_lines.append(
            f"UNVERIFIED_GROUNDING: These fields did not match verbatim source text and were dropped: {', '.join(unverified)}."
        )
    feedback = "\n".join(f"- {e}" for e in feedback_lines)
    prev_json = json.dumps(prev_contract.model_dump(), indent=2)
    return (
        "SELF-CORRECTION FEEDBACK FROM DETERMINISTIC ACCOUNTING VERIFIER:\n"
        f"{feedback}\n\n"
        "Re-examine the original document below carefully, correct ONLY fields that are explicitly "
        "supported verbatim in the source text (leave absent fields null), and ensure exact arithmetic.\n\n"
        f"Previous extraction:\n{prev_json}\n\n"
        f"Original document text:\n{original_text[:28000]}"
    )


async def run_extraction_harness(
    text: str,
    requested_provider: str | None,
    requested_model: str | None,
    settings: Settings,
    ocr_confidence: float = 1.0,
    max_corrections: int = 1,
) -> HarnessOutcome:
    """
    Bounded Self-Correcting Verification Harness:
      1. Extract via configured LLM router (or heuristic fallback)
      2. Enforce strict verbatim source grounding + date/decimal normalization
      3. Run grounded arithmetic reconciliation (never invents ungrounded numbers)
      4. Run exact-Decimal invariant checks
      5. If a real LLM was used and invariant/grounding errors exist, run up to
         `max_corrections` targeted self-correction pass(es) with exact verifier feedback,
         keeping the candidate only if it strictly reduces errors.
      6. Calibrate field confidences against OCR confidence and math consistency.
    """
    raw_contract, provider_used, model_used = await extract_with_router(
        text=text,
        requested_provider=requested_provider,
        requested_model=requested_model,
        settings=settings,
    )
    verified, unverified = verify_and_normalize_extraction(
        raw_contract, text, ocr_confidence=ocr_confidence
    )
    corrections = reconcile_grounded_missing_totals(verified, text)
    inv_errors, math_ok = check_deterministic_invariants(verified)

    attempts = 1
    best_score = len(inv_errors) + len(unverified)

    # Bounded self-correction loop (only for non-heuristic LLMs when errors remain)
    if provider_used != "heuristic" and best_score > 0 and max_corrections > 0:
        for _ in range(max_corrections):
            correction_input = _build_correction_input(text, verified, inv_errors, unverified)
            try:
                retry_raw, retry_prov, retry_model = await extract_with_router(
                    text=correction_input,
                    requested_provider=provider_used,
                    requested_model=model_used,
                    settings=settings,
                )
            except Exception as exc:
                logger.warning("Harness self-correction pass skipped due to error: %s", exc)
                break

            attempts += 1
            retry_verified, retry_unverified = verify_and_normalize_extraction(
                retry_raw, text, ocr_confidence=ocr_confidence
            )
            retry_reconciled = reconcile_grounded_missing_totals(retry_verified, text)
            retry_errors, retry_math_ok = check_deterministic_invariants(retry_verified)
            retry_score = len(retry_errors) + len(retry_unverified)

            if retry_score < best_score:
                corrections.append(
                    f"llm_self_correction_attempt_{attempts}: errors {best_score}->{retry_score}"
                )
                corrections.extend(retry_reconciled)
                verified = retry_verified
                unverified = retry_unverified
                inv_errors = retry_errors
                math_ok = retry_math_ok
                provider_used = retry_prov
                model_used = retry_model
                best_score = retry_score
                if best_score == 0:
                    break
            else:
                break

    _calibrate_all_fields(verified, ocr_confidence=ocr_confidence, math_consistent=math_ok)
    return HarnessOutcome(
        contract=verified,
        provider_used=provider_used,
        model_used=model_used,
        unverified_fields=unverified,
        harness_attempts=attempts,
        harness_corrections=corrections,
        math_consistent=math_ok,
    )
