import { runValidationEngine } from '../src/modules/validation/validation.engine';
import { ExtractionInput } from '../src/modules/validation/validation.types';

function makeValidExtraction(): ExtractionInput {
  return {
    invoice_number: { value: 'INV-2291', confidence: 0.96, source: 'INV-2291' },
    invoice_date: { value: '2026-11-14', confidence: 0.95, source: '14 Nov 2026' },
    supplier_name: { value: 'ATLAS FREIGHT LTD', confidence: 0.94, source: 'ATLAS FREIGHT LTD' },
    customer_name: { value: 'Northwind Traders', confidence: 0.92, source: 'Northwind Traders' },
    subtotal: { value: '4490.0000', confidence: 0.95, source: '4,490.00' },
    tax: { value: '224.5000', confidence: 0.93, source: '224.50' },
    total: { value: '4714.5000', confidence: 0.96, source: '4,714.50' },
    currency: { value: 'USD', confidence: 0.98, source: 'USD' },
    line_items: [
      { description: 'Container handling', quantity: '4', unit_price: '520.00', amount: '2080.00', confidence: 0.95 },
      { description: 'Customs documentation', quantity: '1', unit_price: '310.00', amount: '310.00', confidence: 0.95 },
      { description: 'Sea freight', quantity: '1', unit_price: '2100.00', amount: '2100.00', confidence: 0.95 },
    ],
  };
}

describe('ValidationEngine (exact Decimal)', () => {
  it('passes a clean invoice with zero issues and needsReview=false', () => {
    const res = runValidationEngine(makeValidExtraction(), {
      tolerance: '0.01',
      lowConfidenceThreshold: 0.75,
    });
    expect(res.issues).toHaveLength(0);
    expect(res.needsReview).toBe(false);
    expect(res.overallConfidence).toBeGreaterThan(0.9);
  });

  it('avoids IEEE 754 float drift on 0.10 + 0.20 = 0.30', () => {
    const ext = makeValidExtraction();
    ext.subtotal.value = '0.10';
    ext.tax.value = '0.20';
    ext.total.value = '0.30';
    ext.line_items = [{ description: 'Micro fee', quantity: '1', unit_price: '0.10', amount: '0.10', confidence: 0.95 }];
    const res = runValidationEngine(ext, { tolerance: '0.00', lowConfidenceThreshold: 0.75 });
    expect(res.issues).toHaveLength(0);
    expect(res.needsReview).toBe(false);
  });

  it('detects MISSING_FIELD, INVALID_DATE, INVALID_CURRENCY, INVALID_NUMBER', () => {
    const ext = makeValidExtraction();
    ext.invoice_number.value = null;
    ext.invoice_date.value = '2026-02-31';
    ext.currency.value = 'ZZZ';
    ext.total.value = '-150.00';
    const res = runValidationEngine(ext, { tolerance: '0.01', lowConfidenceThreshold: 0.75 });
    const codes = new Set(res.issues.map((i) => i.code));
    expect(codes).toContain('MISSING_FIELD');
    expect(codes).toContain('INVALID_DATE');
    expect(codes).toContain('INVALID_CURRENCY');
    expect(codes).toContain('INVALID_NUMBER');
    expect(res.needsReview).toBe(true);
  });

  it('detects LINE_TOTAL_MISMATCH, SUBTOTAL_MISMATCH, and TOTAL_MISMATCH', () => {
    const ext = makeValidExtraction();
    ext.line_items[0].amount = '2180.00'; // 4 * 520 = 2080 != 2180
    ext.total.value = '4812.50'; // 4490 + 224.50 = 4714.50 != 4812.50
    const res = runValidationEngine(ext, { tolerance: '0.01', lowConfidenceThreshold: 0.75 });
    const codes = new Set(res.issues.map((i) => i.code));
    expect(codes).toContain('LINE_TOTAL_MISMATCH');
    expect(codes).toContain('SUBTOTAL_MISMATCH');
    expect(codes).toContain('TOTAL_MISMATCH');
    expect(res.needsReview).toBe(true);
  });

  it('detects DUPLICATE_FILE, DUPLICATE_INVOICE, CROSS_DOC_MISMATCH, and LOW_CONFIDENCE', () => {
    const ext = makeValidExtraction();
    ext.subtotal.confidence = 0.62;
    const res = runValidationEngine(ext, {
      tolerance: '0.01',
      lowConfidenceThreshold: 0.75,
      duplicateFileIds: ['doc-prev'],
      duplicateInvoiceIds: ['ext-prev'],
      crossDocMatches: [
        {
          documentId: 'excel-1',
          filename: 'q4_ledger.xlsx',
          invoiceNo: 'INV-2291',
          supplier: 'ATLAS FREIGHT LTD',
          total: '4900.00',
          sourceType: 'xlsx',
        },
      ],
    });
    const codes = new Set(res.issues.map((i) => i.code));
    expect(codes).toContain('DUPLICATE_FILE');
    expect(codes).toContain('DUPLICATE_INVOICE');
    expect(codes).toContain('CROSS_DOC_MISMATCH');
    expect(codes).toContain('LOW_CONFIDENCE');
    expect(res.needsReview).toBe(true);
  });
});
