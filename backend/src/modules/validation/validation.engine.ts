import Decimal from 'decimal.js';
import * as fs from 'fs';
import * as path from 'path';
import {
  CrossDocFieldDiff,
  ExtractionInput,
  ValidationContext,
  ValidationIssueItem,
  ValidationResult,
} from './validation.types';

function loadIso4217(): Record<string, number> {
  const candidates = [
    path.resolve(__dirname, 'iso4217.json'),
    path.resolve(process.cwd(), 'src/modules/validation/iso4217.json'),
    path.resolve(process.cwd(), '../shared/iso4217.json'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return JSON.parse(fs.readFileSync(p, 'utf8')) as Record<string, number>;
    }
  }
  return { USD: 2, EUR: 2, GBP: 2, BDT: 2, JPY: 0, KWD: 3 };
}

export const ISO_4217_MINOR_UNITS: Record<string, number> = loadIso4217();
export const ISO_4217_CURRENCIES = new Set(Object.keys(ISO_4217_MINOR_UNITS));

const STRICT_DECIMAL_RE = /^-?\d{1,14}(?:\.\d{1,4})?$/;

export function parseDecimalStrict(raw: string | null | undefined): Decimal | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = String(raw).trim();
  if (!trimmed || !STRICT_DECIMAL_RE.test(trimmed)) return null;
  try {
    const d = new Decimal(trimmed);
    if (!d.isFinite()) return null;
    return d;
  } catch {
    return null;
  }
}

export function isValidIsoDate(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

function effectiveTolerance(baseTol: string, currencyCode?: string | null): Decimal {
  const configured = parseDecimalStrict(baseTol) ?? new Decimal('0.01');
  if (configured.isZero()) return configured;
  const code = currencyCode?.trim().toUpperCase();
  if (code && code in ISO_4217_MINOR_UNITS) {
    const decimals = ISO_4217_MINOR_UNITS[code];
    if (decimals === 0) return Decimal.max(configured, new Decimal('1'));
    if (decimals === 3) return Decimal.min(configured, new Decimal('0.005'));
  }
  return configured;
}

/**
 * Pure, exact-Decimal invoice validation engine.
 * Implements all 11 validation codes with strict decimal parsing
 * and full ISO 4217 currency support.
 */
export function runValidationEngine(
  extraction: ExtractionInput,
  ctx: ValidationContext,
): ValidationResult {
  const issues: ValidationIssueItem[] = [];
  const tolerance = effectiveTolerance(ctx.tolerance || '0.01', extraction.currency?.value);
  const minConf = ctx.lowConfidenceThreshold ?? 0.75;
  const isCreditNote = ctx.documentSubtype === 'credit_note';

  // 1. Required fields (MISSING_FIELD)
  const requiredFields: Array<{ key: keyof ExtractionInput; label: string }> = [
    { key: 'invoice_number', label: 'Invoice number' },
    { key: 'invoice_date', label: 'Invoice date' },
    { key: 'supplier_name', label: 'Supplier name' },
    { key: 'total', label: 'Total amount' },
    { key: 'currency', label: 'Currency' },
  ];

  for (const { key, label } of requiredFields) {
    const field = extraction[key] as { value: string | null; confidence: number | null };
    if (!field?.value || !String(field.value).trim()) {
      issues.push({
        code: 'MISSING_FIELD',
        severity: 'error',
        field: key,
        message: `${label} is missing and must be reviewed.`,
        details: {},
      });
    }
  }

  // 2. Date format & plausibility (INVALID_DATE)
  if (extraction.invoice_date?.value) {
    if (!isValidIsoDate(extraction.invoice_date.value)) {
      issues.push({
        code: 'INVALID_DATE',
        severity: 'error',
        field: 'invoice_date',
        message: `Invoice date '${extraction.invoice_date.value}' is not a valid calendar date.`,
        details: { value: extraction.invoice_date.value },
      });
    } else {
      const dt = new Date(`${extraction.invoice_date.value}T00:00:00Z`);
      const maxFuture = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
      if (dt > maxFuture) {
        issues.push({
          code: 'INVALID_DATE',
          severity: 'warning',
          field: 'invoice_date',
          message: `Invoice date '${extraction.invoice_date.value}' is more than 1 year in the future.`,
          details: { value: extraction.invoice_date.value, reason: 'far_future' },
        });
      }
    }
  } else if (extraction.invoice_date?.source && String(extraction.invoice_date.source).trim()) {
    issues.push({
      code: 'INVALID_DATE',
      severity: 'error',
      field: 'invoice_date',
      message: `Extracted date text '${extraction.invoice_date.source}' is not a valid calendar date.`,
      details: { raw: extraction.invoice_date.source },
    });
  }

  // 2b. Due date format & ordering relative to invoice_date (INVALID_DATE)
  if (extraction.due_date?.value) {
    if (!isValidIsoDate(extraction.due_date.value)) {
      issues.push({
        code: 'INVALID_DATE',
        severity: 'warning',
        field: 'due_date',
        message: `Due date '${extraction.due_date.value}' is not a valid calendar date.`,
        details: { value: extraction.due_date.value },
      });
    } else if (
      extraction.invoice_date?.value &&
      isValidIsoDate(extraction.invoice_date.value) &&
      extraction.due_date.value < extraction.invoice_date.value
    ) {
      issues.push({
        code: 'INVALID_DATE',
        severity: 'warning',
        field: 'due_date',
        message: `Due date (${extraction.due_date.value}) is earlier than invoice date (${extraction.invoice_date.value}).`,
        details: {
          due_date: extraction.due_date.value,
          invoice_date: extraction.invoice_date.value,
          reason: 'due_before_invoice',
        },
      });
    }
  }

  // 3. Currency ISO 4217 (INVALID_CURRENCY)
  if (
    extraction.currency?.value &&
    !ISO_4217_CURRENCIES.has(extraction.currency.value.trim().toUpperCase())
  ) {
    issues.push({
      code: 'INVALID_CURRENCY',
      severity: 'error',
      field: 'currency',
      message: `Currency '${extraction.currency.value}' is not a valid ISO 4217 code.`,
      details: { value: extraction.currency.value },
    });
  }

  // 4. Strict numeric parsing & non-negative total unless credit_note (INVALID_NUMBER)
  const subtotalDec = parseDecimalStrict(extraction.subtotal?.value);
  const discountDec = parseDecimalStrict(extraction.discount?.value);
  const taxDec = parseDecimalStrict(extraction.tax?.value);
  const totalDec = parseDecimalStrict(extraction.total?.value);

  for (const [name, raw, parsed] of [
    ['subtotal', extraction.subtotal?.value, subtotalDec],
    ['discount', extraction.discount?.value, discountDec],
    ['tax', extraction.tax?.value, taxDec],
    ['total', extraction.total?.value, totalDec],
  ] as const) {
    if (raw !== null && raw !== undefined && String(raw).trim() !== '' && parsed === null) {
      issues.push({
        code: 'INVALID_NUMBER',
        severity: 'error',
        field: name,
        message: `Field '${name}' has invalid decimal value '${raw}'.`,
        details: { value: raw },
      });
    }
  }

  if (discountDec !== null && discountDec.isNegative()) {
    issues.push({
      code: 'INVALID_NUMBER',
      severity: 'error',
      field: 'discount',
      message: `Discount cannot be negative (${discountDec.toFixed(2)}).`,
      details: { value: discountDec.toFixed(4) },
    });
  }

  if (totalDec !== null && totalDec.isNegative() && !isCreditNote) {
    issues.push({
      code: 'INVALID_NUMBER',
      severity: 'error',
      field: 'total',
      message: `Invoice total cannot be negative (${totalDec.toFixed(2)}) unless marked as a credit note.`,
      details: { value: totalDec.toFixed(4) },
    });
  }

  // 5. Line item arithmetic: qty * unit_price = amount (LINE_TOTAL_MISMATCH)
  let lineSum = new Decimal(0);
  let validLineAmounts = 0;

  (extraction.line_items || []).forEach((item, idx) => {
    const qty = parseDecimalStrict(item.quantity);
    const unit = parseDecimalStrict(item.unit_price);
    const amt = parseDecimalStrict(item.amount);

    if (amt !== null) {
      lineSum = lineSum.plus(amt);
      validLineAmounts += 1;
    }

    if (qty !== null && unit !== null && amt !== null) {
      const expected = qty.times(unit);
      const diff = expected.minus(amt).abs();
      if (diff.gt(tolerance)) {
        issues.push({
          code: 'LINE_TOTAL_MISMATCH',
          severity: 'error',
          field: `line_items[${idx}].amount`,
          message: `Line ${idx + 1} (${item.description || 'item'}): ${qty.toFixed(2)} × ${unit.toFixed(2)} = ${expected.toFixed(2)}, but extracted ${amt.toFixed(2)}.`,
          details: {
            line_index: idx,
            expected: expected.toFixed(4),
            actual: amt.toFixed(4),
            difference: diff.toFixed(4),
          },
        });
      }
    }
  });

  // 6. Subtotal arithmetic: sum(line_items) = subtotal (SUBTOTAL_MISMATCH)
  if (validLineAmounts > 0 && subtotalDec !== null) {
    const diff = lineSum.minus(subtotalDec).abs();
    if (diff.gt(tolerance)) {
      issues.push({
        code: 'SUBTOTAL_MISMATCH',
        severity: 'error',
        field: 'subtotal',
        message: `Sum of line items is ${lineSum.toFixed(2)}, but subtotal is ${subtotalDec.toFixed(2)} (diff ${diff.toFixed(2)}).`,
        details: {
          line_sum: lineSum.toFixed(4),
          subtotal: subtotalDec.toFixed(4),
          difference: diff.toFixed(4),
        },
      });
    }
  }

  // 7. Total arithmetic: subtotal - discount + tax = total (fallback to sum(lines) when subtotal missing)
  const effectiveBase = subtotalDec ?? (validLineAmounts > 0 ? lineSum : null);
  if (effectiveBase !== null && totalDec !== null) {
    const effectiveDiscount = discountDec ?? new Decimal(0);
    const effectiveTax = taxDec ?? new Decimal(0);
    const expectedTotal = effectiveBase.minus(effectiveDiscount).plus(effectiveTax);
    const diff = expectedTotal.minus(totalDec).abs();
    if (diff.gt(tolerance)) {
      const formula = effectiveDiscount.isZero()
        ? `${subtotalDec ? 'Subtotal' : 'Sum of lines'} (${effectiveBase.toFixed(2)}) + tax (${effectiveTax.toFixed(2)}) = ${expectedTotal.toFixed(2)}`
        : `${subtotalDec ? 'Subtotal' : 'Sum of lines'} (${effectiveBase.toFixed(2)}) - discount (${effectiveDiscount.toFixed(2)}) + tax (${effectiveTax.toFixed(2)}) = ${expectedTotal.toFixed(2)}`;
      issues.push({
        code: 'TOTAL_MISMATCH',
        severity: 'error',
        field: 'total',
        message: `${formula}, but total is ${totalDec.toFixed(2)} (off by ${diff.toFixed(2)}).`,
        details: {
          expected_total: expectedTotal.toFixed(4),
          actual_total: totalDec.toFixed(4),
          discount: effectiveDiscount.toFixed(4),
          difference: diff.toFixed(4),
        },
      });
    }
  }

  // 8. Duplicate file hash (DUPLICATE_FILE)
  if (ctx.duplicateFileIds && ctx.duplicateFileIds.length > 0) {
    issues.push({
      code: 'DUPLICATE_FILE',
      severity: 'warning',
      field: 'document',
      message: `Identical file (SHA-256) was already uploaded (${ctx.duplicateFileIds.length} match).`,
      details: { matching_document_ids: ctx.duplicateFileIds },
    });
  }

  // 9. Duplicate invoice (DUPLICATE_INVOICE)
  if (ctx.duplicateInvoiceIds && ctx.duplicateInvoiceIds.length > 0) {
    issues.push({
      code: 'DUPLICATE_INVOICE',
      severity: 'error',
      field: 'invoice_number',
      message: `Duplicate invoice detected with same supplier, invoice number, and total.`,
      details: { matching_extraction_ids: ctx.duplicateInvoiceIds },
    });
  }

  // 10. Advanced Cross-Document Verification (PDF↔PDF and PDF↔Excel/CSV across 7 fields)
  if (ctx.crossDocMatches && ctx.crossDocMatches.length > 0) {
    const normStr = (v?: string | null) =>
      (v || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');

    for (const ref of ctx.crossDocMatches) {
      // Never compare unrelated documents whose invoice numbers do not match
      if (
        extraction.invoice_number?.value &&
        ref.invoiceNo &&
        normStr(extraction.invoice_number.value) !== normStr(ref.invoiceNo)
      ) {
        continue;
      }

      const mismatches: CrossDocFieldDiff[] = [];

      if (ref.supplier && extraction.supplier_name?.value && normStr(ref.supplier) !== normStr(extraction.supplier_name.value)) {
        mismatches.push({
          field: 'supplier_name',
          original_value: extraction.supplier_name.value,
          compared_value: ref.supplier,
          difference: null,
          explanation: `Supplier '${extraction.supplier_name.value}' differs from '${ref.supplier}' in ${ref.filename}.`,
        });
      }

      if (ref.invoiceDate && extraction.invoice_date?.value && ref.invoiceDate !== extraction.invoice_date.value) {
        mismatches.push({
          field: 'invoice_date',
          original_value: extraction.invoice_date.value,
          compared_value: ref.invoiceDate,
          difference: null,
          explanation: `Invoice date ${extraction.invoice_date.value} differs from ${ref.invoiceDate} in ${ref.filename}.`,
        });
      }

      if (
        ref.currency &&
        extraction.currency?.value &&
        ref.currency.trim().toUpperCase() !== extraction.currency.value.trim().toUpperCase()
      ) {
        mismatches.push({
          field: 'currency',
          original_value: extraction.currency.value.trim().toUpperCase(),
          compared_value: ref.currency.trim().toUpperCase(),
          difference: null,
          explanation: `Currency ${extraction.currency.value} differs from ${ref.currency} in ${ref.filename}.`,
        });
      }

      const compareDec = (fieldName: string, label: string, actual: Decimal | null, peerRaw?: string | null) => {
        const peer = parseDecimalStrict(peerRaw);
        if (actual !== null && peer !== null) {
          const d = actual.minus(peer).abs();
          if (d.gt(tolerance)) {
            mismatches.push({
              field: fieldName,
              original_value: actual.toFixed(4),
              compared_value: peer.toFixed(4),
              difference: actual.minus(peer).toFixed(4),
              explanation: `${label} ${actual.toFixed(2)} differs from ${peer.toFixed(2)} in ${ref.filename} (diff ${d.toFixed(2)}).`,
            });
          }
        }
      };

      compareDec('subtotal', 'Subtotal', subtotalDec, ref.subtotal);
      compareDec('tax', 'Tax', taxDec, ref.tax);
      compareDec('total', 'Total', totalDec, ref.total);

      if (
        typeof ref.lineItemCount === 'number' &&
        ref.lineItemCount > 0 &&
        (extraction.line_items?.length ?? 0) > 0 &&
        ref.lineItemCount !== extraction.line_items.length
      ) {
        mismatches.push({
          field: 'line_items',
          original_value: `${extraction.line_items.length} line item(s)`,
          compared_value: `${ref.lineItemCount} line item(s)`,
          difference: String(extraction.line_items.length - ref.lineItemCount),
          explanation: `Line item count (${extraction.line_items.length}) differs from ${ref.filename} (${ref.lineItemCount}).`,
        });
      }

      if (mismatches.length > 0) {
        const primaryField = mismatches.some((m) => m.field === 'total')
          ? 'total'
          : mismatches[0].field;
        issues.push({
          code: 'CROSS_DOC_MISMATCH',
          severity: 'error',
          field: primaryField,
          message: `Cross-document conflict with ${ref.filename} (${ref.sourceType}) for invoice ${ref.invoiceNo}: ${mismatches.map((m) => m.field).join(', ')}.`,
          details: {
            reference_document_id: ref.documentId,
            reference_filename: ref.filename,
            reference_source_type: ref.sourceType,
            reference_page_no: ref.pageNo ?? 1,
            reference_review_status: ref.reviewStatus ?? null,
            reference_total: ref.total,
            reference_supplier: ref.supplier,
            actual_total: totalDec?.toFixed(4) ?? null,
            actual_supplier: extraction.supplier_name?.value ?? null,
            mismatches,
          },
        });
      }
    }
  }

  // 11. Low confidence check — only on required / high-impact financial fields (not optional customer_name or human-edited null confidence)
  const highImpactFields: Array<{ key: keyof ExtractionInput; field: { value: string | null; confidence: number | null } }> = [
    { key: 'invoice_number', field: extraction.invoice_number },
    { key: 'invoice_date', field: extraction.invoice_date },
    { key: 'supplier_name', field: extraction.supplier_name },
    { key: 'subtotal', field: extraction.subtotal },
    { key: 'tax', field: extraction.tax },
    { key: 'total', field: extraction.total },
    { key: 'currency', field: extraction.currency },
  ];

  const confScores: number[] = [];
  let hasLowConfidence = false;

  for (const { key, field } of highImpactFields) {
    if (field?.value !== null && field?.value !== undefined && String(field.value).trim() !== '') {
      // LL-N10: Human-edited fields have confidence = null (verified by reviewer, no stale AI confidence)
      if (field.confidence === null) {
        continue;
      }
      const c = Number(field.confidence ?? 0);
      confScores.push(c);
      if (c < minConf) {
        hasLowConfidence = true;
        issues.push({
          code: 'LOW_CONFIDENCE',
          severity: 'warning',
          field: key,
          message: `Field '${key}' has low extraction confidence (${Math.round(c * 100)}%).`,
          details: { confidence: c, threshold: minConf },
        });
      }
    }
  }

  const overallConfidence =
    confScores.length > 0
      ? Number((confScores.reduce((a, b) => a + b, 0) / confScores.length).toFixed(4))
      : 0;

  const hasError = issues.some((i) => i.severity === 'error');
  const needsReview = hasError || hasLowConfidence || overallConfidence < minConf;

  return { issues, needsReview, overallConfidence };
}
