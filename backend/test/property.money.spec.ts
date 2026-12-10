import * as fc from 'fast-check';
import { parseDecimalStrict, runValidationEngine } from '../src/modules/validation/validation.engine';

describe('LL-T01 Property-based money & validation invariants (fast-check)', () => {
  it('always parses valid integer/decimal strings with <= 4 fractional digits accurately', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 999_999_999 }),
        fc.integer({ min: 0, max: 9999 }),
        (whole, frac) => {
          const fracStr = String(frac).padStart(4, '0');
          const raw = `${whole}.${fracStr}`;
          const parsed = parseDecimalStrict(raw);
          expect(parsed).not.toBeNull();
          expect(parsed!.toFixed(4)).toBe(raw);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('never accepts comma-formatted, hex, or alphabetic strings in parseDecimalStrict', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.integer({ min: 1, max: 999 }).map((n) => `${n},000.00`),
          fc.integer({ min: 1, max: 255 }).map((n) => `0x${n.toString(16)}`),
          fc.stringMatching(/^[a-zA-Z]{2,8}$/),
        ),
        (bad) => {
          expect(parseDecimalStrict(bad)).toBeNull();
        },
      ),
      { numRuns: 150 },
    );
  });

  it('subtotal + tax === total never triggers TOTAL_MISMATCH for any exact cents pair', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.integer({ min: 0, max: 250_000 }),
        (subCents, taxCents) => {
          const sub = (subCents / 100).toFixed(2);
          const tax = (taxCents / 100).toFixed(2);
          const tot = ((subCents + taxCents) / 100).toFixed(2);
          const res = runValidationEngine(
            {
              invoice_number: { value: 'INV-PROP', confidence: 0.99 },
              invoice_date: { value: '2026-11-14', confidence: 0.99 },
              supplier_name: { value: 'Property Corp', confidence: 0.99 },
              customer_name: { value: 'Buyer Ltd', confidence: 0.99 },
              subtotal: { value: sub, confidence: 0.99 },
              tax: { value: tax, confidence: 0.99 },
              total: { value: tot, confidence: 0.99 },
              currency: { value: 'USD', confidence: 0.99 },
              line_items: [{ description: 'Item', quantity: '1', unit_price: sub, amount: sub, confidence: 0.99 }],
            },
            { tolerance: '0.00', lowConfidenceThreshold: 0.75 },
          );
          expect(res.issues.some((i) => i.code === 'TOTAL_MISMATCH')).toBe(false);
        },
      ),
      { numRuns: 150 },
    );
  });
});
