/**
 * Format a PostgreSQL NUMERIC / Decimal string for display without EVER converting
 * to an IEEE 754 float (enforces agent.md Hard Rule #2).
 */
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

export function formatMoney(
  raw: string | null | undefined,
  currency?: string | null,
  decimals = 2,
): string {
  const formatted = formatDecimalString(raw, decimals);
  if (formatted === '—') return '—';
  return currency ? `${currency} ${formatted}` : formatted;
}
