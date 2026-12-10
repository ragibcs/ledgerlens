/**
 * Currency minor units (ISO 4217) for exact string-only money formatting (LL-N18).
 * Never converts monetary strings to IEEE 754 floats (agent.md Hard Rule #2).
 */
const ZERO_DECIMAL_CURRENCIES = new Set(['JPY', 'KRW', 'VND', 'CLP', 'IDR', 'ISK', 'HUF', 'UGX', 'XOF', 'XAF']);
const THREE_DECIMAL_CURRENCIES = new Set(['KWD', 'BHD', 'OMR', 'JOD', 'TND', 'IQD', 'LYD']);

export function currencyMinorUnits(currency?: string | null): number {
  if (!currency) return 2;
  const code = currency.trim().toUpperCase();
  if (ZERO_DECIMAL_CURRENCIES.has(code)) return 0;
  if (THREE_DECIMAL_CURRENCIES.has(code)) return 3;
  return 2;
}

export function formatDecimalString(raw: string | null | undefined, decimals = 2): string {
  if (raw === null || raw === undefined) return '—';
  const trimmed = String(raw).trim();
  if (!trimmed) return '—';

  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!m) return trimmed;

  const sign = m[1];
  const intPart = m[2].replace(/^0+(?=\d)/, '');
  const fracRaw = m[3] || '';
  const intFormatted = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

  if (decimals <= 0) {
    return `${sign}${intFormatted}`;
  }
  const fracPadded = (fracRaw + '0'.repeat(decimals)).slice(0, decimals);
  return `${sign}${intFormatted}.${fracPadded}`;
}

export function formatMoneyInput(raw: string | null | undefined, currency?: string | null): string {
  if (raw === null || raw === undefined) return '';
  const trimmed = String(raw).trim();
  if (!trimmed) return '';
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!m) return trimmed;
  const decimals = currencyMinorUnits(currency);
  const sign = m[1];
  const intPart = m[2].replace(/^0+(?=\d)/, '');
  const fracRaw = m[3] || '';
  if (decimals <= 0) {
    return `${sign}${intPart}`;
  }
  // Keep extra non-zero digits if present; otherwise trim storage trailing zeros to minor unit
  const significantFrac = fracRaw.replace(/0+$/, '');
  const targetLen = Math.max(decimals, significantFrac.length);
  const fracPadded = (fracRaw + '0'.repeat(targetLen)).slice(0, targetLen);
  return `${sign}${intPart}.${fracPadded}`;
}

export function formatMoney(
  raw: string | null | undefined,
  currency?: string | null,
  decimals?: number,
): string {
  const effectiveDecimals = decimals !== undefined ? decimals : currencyMinorUnits(currency);
  const formatted = formatDecimalString(raw, effectiveDecimals);
  if (formatted === '—') return '—';
  return currency ? `${currency} ${formatted}` : formatted;
}

export function formatReviewHeadline(reviewCount: number): string {
  if (reviewCount <= 0) return 'Every invoice in the ledger is checked.';
  return reviewCount === 1
    ? '1 invoice wants a second look.'
    : `${reviewCount} invoices want a second look.`;
}
