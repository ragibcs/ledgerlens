import { runValidationEngine } from '../src/modules/validation/validation.engine';
import { ExtractionInput } from '../src/modules/validation/validation.types';

function makeBase(): ExtractionInput {
  return {
    invoice_number: { value: 'INV-5001', confidence: 0.96, source: 'INV-5001' },
    invoice_date: { value: '2026-11-14', confidence: 0.95, source: '2026-11-14' },
    supplier_name: { value: 'ATLAS FREIGHT LTD', confidence: 0.94, source: 'ATLAS FREIGHT LTD' },
    customer_name: { value: 'Northwind Traders', confidence: 0.92, source: 'Northwind Traders' },
    subtotal: { value: '1000.00', confidence: 0.95, source: '1000.00' },
    tax: { value: '50.00', confidence: 0.93, source: '50.00' },
    total: { value: '1050.00', confidence: 0.96, source: '1050.00' },
    currency: { value: 'USD', confidence: 0.98, source: 'USD' },
    line_items: [
      { description: 'Freight', quantity: '2', unit_price: '500.00', amount: '1000.00', confidence: 0.95 },
    ],
  };
}

describe('LL-D05 Validation engine strictness and completeness', () => {
  it('rejects hex, binary, and underscore literals as INVALID_NUMBER', () => {
    for (const bad of ['0x1F', '0b101', '1_000', '1e3']) {
      const ext = makeBase();
      ext.total.value = bad;
      const res = runValidationEngine(ext, { tolerance: '0.01', lowConfidenceThreshold: 0.75 });
      expect(res.issues.some((i) => i.code === 'INVALID_NUMBER' && i.field === 'total')).toBe(true);
    }
  });

  it('accepts full ISO 4217 currencies like PKR, LKR, NPR, QAR, KWD, NGN, EGP', () => {
    for (const code of ['PKR', 'LKR', 'NPR', 'QAR', 'KWD', 'NGN', 'EGP']) {
      const ext = makeBase();
      ext.currency.value = code;
      const res = runValidationEngine(ext, { tolerance: '0.01', lowConfidenceThreshold: 0.75 });
      expect(res.issues.some((i) => i.code === 'INVALID_CURRENCY')).toBe(false);
    }
  });

  it('checks sum(lines) + tax = total fallback even when subtotal is missing', () => {
    const ext = makeBase();
    ext.subtotal.value = null;
    ext.total.value = '1200.00'; // lines(1000) + tax(50) = 1050 != 1200
    const res = runValidationEngine(ext, { tolerance: '0.01', lowConfidenceThreshold: 0.75 });
    expect(res.issues.some((i) => i.code === 'TOTAL_MISMATCH')).toBe(true);
  });

  it('does not fire LOW_CONFIDENCE on optional customer_name', () => {
    const ext = makeBase();
    ext.customer_name.confidence = 0.4;
    const res = runValidationEngine(ext, { tolerance: '0.01', lowConfidenceThreshold: 0.75 });
    expect(res.issues.some((i) => i.code === 'LOW_CONFIDENCE' && i.field === 'customer_name')).toBe(false);
  });

  it('allows negative total on credit_note subtype without INVALID_NUMBER', () => {
    const ext = makeBase();
    ext.subtotal.value = '-1000.00';
    ext.tax.value = '-50.00';
    ext.total.value = '-1050.00';
    ext.line_items = [{ description: 'Credit', quantity: '1', unit_price: '-1000.00', amount: '-1000.00', confidence: 0.95 }];
    const res = runValidationEngine(ext, {
      tolerance: '0.01',
      lowConfidenceThreshold: 0.75,
      documentSubtype: 'credit_note',
    } as any);
    expect(res.issues.some((i) => i.code === 'INVALID_NUMBER')).toBe(false);
  });
});
