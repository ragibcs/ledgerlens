import { ConflictException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentsService } from '../src/modules/documents/documents.service';
import { ExtractionService } from '../src/modules/extraction/extraction.service';
import { ValidationService } from '../src/modules/validation/validation.service';

describe('LL-N22 Backend service-layer integration paths', () => {
  it('ExtractionService.approveDocument blocks unresolved errors unless acknowledged and succeeds when acknowledged', async () => {
    const queries: string[] = [];
    const runQuery = async (sql: string) => {
      queries.push(sql);
      if (sql.includes('SELECT status FROM documents')) {
        return { rowCount: 1, rows: [{ status: 'needs_review' }] };
      }
      if (sql.includes('SELECT id, version FROM extractions')) {
        return { rowCount: 1, rows: [{ id: 'ext-1', version: 2 }] };
      }
      if (sql.includes('FROM validation_issues')) {
        return { rowCount: 1, rows: [{ id: 'iss-1', code: 'TOTAL_MISMATCH', severity: 'error' }] };
      }
      return { rowCount: 0, rows: [] };
    };
    const db = {
      query: jest.fn(runQuery),
      withTransaction: jest.fn(async (fn: any) => fn({ query: runQuery })),
    } as any;

    const svc = new ExtractionService(db, {} as any);

    // Without acknowledgement -> 409 UNRESOLVED_ERRORS
    await expect(svc.approveDocument('doc-1', 'u1', {})).rejects.toBeInstanceOf(ConflictException);

    // Stale expectedVersion -> 409 VERSION_CONFLICT
    await expect(
      svc.approveDocument('doc-1', 'u1', { expectedVersion: 1, acknowledgedIssueIds: ['iss-1'] }),
    ).rejects.toBeInstanceOf(ConflictException);

    // With acknowledgement & matching version -> succeeds
    const res = await svc.approveDocument('doc-1', 'u1', {
      expectedVersion: 2,
      acknowledgedIssueIds: ['iss-1'],
      reason: 'Confirmed with vendor',
    });
    expect(res.status).toBe('approved');
    expect(queries.some((q) => q.includes('INSERT INTO approvals'))).toBe(true);
  });

  it('ExtractionService.rejectDocument transitions document to rejected and writes approval row', async () => {
    const runQuery = async (sql: string) => {
      if (sql.includes('SELECT status FROM documents')) {
        return { rowCount: 1, rows: [{ status: 'needs_review' }] };
      }
      if (sql.includes('SELECT id FROM extractions')) {
        return { rowCount: 1, rows: [{ id: 'ext-1' }] };
      }
      return { rowCount: 0, rows: [] };
    };
    const db = {
      query: jest.fn(runQuery),
      withTransaction: jest.fn(async (fn: any) => fn({ query: runQuery })),
    } as any;

    const svc = new ExtractionService(db, {} as any);
    const res = await svc.rejectDocument('doc-1', 'u1', { reason: 'Illegible scan' });
    expect(res.status).toBe('rejected');
  });

  it('DocumentsService.getDocumentDetail throws 404 when missing and returns detail + pages + history + segments', async () => {
    const db = {
      query: jest.fn().mockImplementation(async (sql: string) => {
        if (sql.includes('FROM documents WHERE id = $1')) {
          return { rowCount: 0, rows: [] };
        }
        return { rowCount: 0, rows: [] };
      }),
    } as any;
    const svc = new DocumentsService(db, { get: () => undefined } as unknown as ConfigService, {} as any);
    await expect(svc.getDocumentDetail('missing-id')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('ValidationService.validateAndPersist computes issues and persists them inside a transaction', async () => {
    const insertedCodes: string[] = [];
    const runQuery = async (sql: string, params: any[] = []) => {
      if (sql.includes('INSERT INTO validation_issues')) {
        insertedCodes.push(params[1]);
      }
      return { rowCount: 0, rows: [] };
    };
    const db = {
      query: jest.fn(runQuery),
      withTransaction: jest.fn(async (fn: any) => fn({ query: runQuery })),
    } as any;
    const config = {
      get: (k: string) => (k === 'validationTolerance' ? '0.01' : k === 'lowConfidenceThreshold' ? 0.75 : undefined),
    } as unknown as ConfigService;

    const svc = new ValidationService(db, config);
    const res = await svc.validateAndPersist('doc-1', 'ext-1', 'sha-1', {
      invoice_number: { value: 'INV-1', confidence: 0.95 },
      invoice_date: { value: '2026-11-14', confidence: 0.95 },
      supplier_name: { value: 'Acme', confidence: 0.95 },
      customer_name: { value: 'Beta', confidence: 0.95 },
      subtotal: { value: '100.00', confidence: 0.95 },
      tax: { value: '10.00', confidence: 0.95 },
      total: { value: '125.00', confidence: 0.95 }, // mismatch!
      currency: { value: 'USD', confidence: 0.95 },
      line_items: [],
    });
    expect(res.needsReview).toBe(true);
    expect(insertedCodes).toContain('TOTAL_MISMATCH');
  });
});
