import { runValidationEngine } from '../src/modules/validation/validation.engine';
import { ExtractionInput } from '../src/modules/validation/validation.types';

function makeBaseExtraction(overrides: Partial<ExtractionInput> = {}): ExtractionInput {
  return {
    invoice_number: { value: 'INV-9001', confidence: 0.95 },
    invoice_date: { value: '2026-05-14', confidence: 0.94 },
    due_date: { value: '2026-06-14', confidence: 0.92 },
    supplier_name: { value: 'Atlas Freight Ltd', confidence: 0.95 },
    customer_name: { value: 'Northwind Traders', confidence: 0.91 },
    subtotal: { value: '1000.0000', confidence: 0.95 },
    discount: { value: '100.0000', confidence: 0.92 },
    tax: { value: '90.0000', confidence: 0.93 },
    total: { value: '990.0000', confidence: 0.96 },
    currency: { value: 'USD', confidence: 0.98 },
    line_items: [
      { description: 'Freight corridor', quantity: '4.0000', unit_price: '250.0000', amount: '1000.0000', confidence: 0.95 },
    ],
    ...overrides,
  };
}

describe('Validation Engine V2.0 (Discount, Due Date, Multi-Field Cross-Doc)', () => {
  it('validates subtotal - discount + tax = total cleanly in exact Decimal', () => {
    const res = runValidationEngine(makeBaseExtraction(), {
      tolerance: '0.01',
      lowConfidenceThreshold: 0.75,
    });
    expect(res.issues).toHaveLength(0);
    expect(res.needsReview).toBe(false);
  });

  it('flags due_date earlier than invoice_date as INVALID_DATE warning', () => {
    const res = runValidationEngine(
      makeBaseExtraction({ due_date: { value: '2026-05-01', confidence: 0.9 } }),
      { tolerance: '0.01', lowConfidenceThreshold: 0.75 },
    );
    const issue = res.issues.find((i) => i.code === 'INVALID_DATE' && i.field === 'due_date');
    expect(issue).toBeDefined();
    expect(issue?.severity).toBe('warning');
  });

  it('flags negative discount as INVALID_NUMBER error', () => {
    const res = runValidationEngine(
      makeBaseExtraction({ discount: { value: '-50.00', confidence: 0.9 } }),
      { tolerance: '0.01', lowConfidenceThreshold: 0.75 },
    );
    expect(res.issues.some((i) => i.code === 'INVALID_NUMBER' && i.field === 'discount')).toBe(true);
  });

  it('produces detailed multi-field cross-document diffs across PDF and Excel peers without matching unrelated invoices', () => {
    const res = runValidationEngine(makeBaseExtraction(), {
      tolerance: '0.01',
      lowConfidenceThreshold: 0.75,
      crossDocMatches: [
        {
          documentId: 'peer-xlsx-1',
          filename: 'may_ledger.xlsx',
          invoiceNo: 'INV-9001',
          supplier: 'Atlas Freight Ltd',
          invoiceDate: '2026-05-15',
          currency: 'EUR',
          subtotal: '1000.0000',
          tax: '120.0000',
          total: '1020.0000',
          lineItemCount: 2,
          sourceType: 'xlsx',
          pageNo: 1,
          reviewStatus: 'approved',
        },
        {
          // Unrelated invoice with identical amount — must NOT produce false mismatch
          documentId: 'peer-unrelated',
          filename: 'other.pdf',
          invoiceNo: 'INV-7777',
          supplier: 'Different Vendor',
          total: '990.0000',
          sourceType: 'pdf_digital',
        },
      ],
    });

    const crossIssues = res.issues.filter((i) => i.code === 'CROSS_DOC_MISMATCH');
    expect(crossIssues).toHaveLength(1);
    const diffs = crossIssues[0].details.mismatches as Array<{ field: string; difference: string | null }>;
    const fields = diffs.map((d) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['invoice_date', 'currency', 'tax', 'total', 'line_items']));
    expect(crossIssues[0].details.reference_review_status).toBe('approved');
    expect(crossIssues[0].details.reference_page_no).toBe(1);
  });
});
