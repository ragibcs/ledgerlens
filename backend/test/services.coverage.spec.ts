import { ConfigService } from '@nestjs/config';
import { DocumentsService } from '../src/modules/documents/documents.service';
import { SearchService } from '../src/modules/search/search.service';

describe('LL-T01 Service-layer coverage (DocumentsService export/bulkApprove/delete & SearchService degraded)', () => {
  const mockConfig = {
    get: (k: string) => {
      if (k === 'processingServiceUrl') return 'http://127.0.0.1:1';
      if (k === 'qdrantUrl') return 'http://127.0.0.1:1';
      if (k === 'qdrantCollection') return 'test_col';
      return undefined;
    },
  } as unknown as ConfigService;

  const mockLogger = { log: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } as any;

  it('exportApproved neutralizes CSV formula injection (=, +, -, @)', async () => {
    const mockDb = {
      query: jest.fn().mockResolvedValue({
        rows: [
          {
            document_id: 'doc-1',
            filename: 'inv.pdf',
            invoice_no: '=CMD|calc',
            invoice_date: '2026-11-14',
            supplier: '+EVIL_VENDOR',
            customer: '@HACK',
            subtotal: '100.00',
            tax: '5.00',
            total: '105.00',
            currency: 'USD',
          },
        ],
      }),
    } as any;

    const svc = new DocumentsService(mockDb, mockConfig, {} as any);
    const out = await svc.exportApproved('csv');
    expect(out.contentType).toContain('text/csv');
    expect(out.body).toContain(`"'=CMD|calc"`);
    expect(out.body).toContain(`"'+EVIL_VENDOR"`);
    expect(out.body).toContain(`"'@HACK"`);
  });

  it('bulkApproveClean approves only clean completed documents and writes approval audit rows', async () => {
    const queries: string[] = [];
    const mockClient = {
      query: jest.fn().mockImplementation(async (sql: string) => {
        queries.push(sql);
        return { rows: [], rowCount: 1 };
      }),
    };
    const mockDb = {
      query: jest.fn().mockResolvedValue({
        rows: [{ doc_id: 'd1', ext_id: 'e1', version: 2 }],
      }),
      withTransaction: jest.fn().mockImplementation(async (fn: any) => fn(mockClient)),
    } as any;

    const svc = new DocumentsService(mockDb, mockConfig, {} as any);
    const res = await svc.bulkApproveClean('user-1', 0.85);
    expect(res.approvedCount).toBe(1);
    expect(queries.some((q) => q.includes('INSERT INTO approvals'))).toBe(true);
  });

  it('SearchService reports degraded=["semantic"] when embedding/Qdrant service is unreachable', async () => {
    const mockDb = {
      query: jest.fn().mockResolvedValue({ rows: [] }),
    } as any;
    const svc = new SearchService(mockDb, mockConfig, mockLogger);
    const res = await svc.search({ q: 'freight', mode: 'hybrid' });
    expect(res.degraded).toContain('semantic');
  });
});
