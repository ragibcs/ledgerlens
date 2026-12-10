import * as http from 'http';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ConfigService } from '@nestjs/config';
import { JobsService } from '../src/modules/jobs/jobs.service';
import { SearchService } from '../src/modules/search/search.service';

describe('LL-N02 ProcessingClient & X-Internal-Token enforcement', () => {
  const SECRET = 'super-secret-internal-token-123';
  let server: http.Server;
  let baseUrl: string;
  const seenCalls: Array<{ path: string; token: string | undefined; requestId: string | undefined }> = [];

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const urlPath = (req.url || '').split('?')[0];
      const token = req.headers['x-internal-token'] as string | undefined;
      const requestId = req.headers['x-request-id'] as string | undefined;
      seenCalls.push({ path: urlPath, token, requestId });

      // Drain body
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        if (token !== SECRET) {
          res.writeHead(401, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ detail: 'Invalid or missing X-Internal-Token' }));
          return;
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        if (urlPath === '/health') {
          res.end(JSON.stringify({ status: 'ok' }));
        } else if (urlPath === '/inspect') {
          res.end(JSON.stringify({ page_count: 1, mime: 'application/pdf' }));
        } else if (urlPath === '/parse') {
          res.end(
            JSON.stringify({
              source_type: 'pdf_digital',
              page_count: 2,
              ocr_used: false,
              pages: [
                { page_no: 1, page_hash: 'h1', text: 'Invoice INV-100 Total 100.00 USD', ocr_used: false, ocr_confidence: 1, sheet_name: null, metadata: {} },
                { page_no: 2, page_hash: 'h2', text: 'Page 2 line items', ocr_used: false, ocr_confidence: 1, sheet_name: null, metadata: {} },
              ],
              spreadsheet_rows: [],
            }),
          );
        } else if (urlPath === '/segment') {
          res.end(JSON.stringify([{ segment_index: 0, text: 'Invoice INV-100 Total 100.00 USD' }]));
        } else if (urlPath === '/extract') {
          res.end(
            JSON.stringify({
              document_class: 'invoice',
              provider_used: 'heuristic',
              model_used: 'regex-v1',
              unverified_fields: [],
              extraction: {
                invoice_number: { value: 'INV-100', confidence: 0.95, source: 'INV-100' },
                invoice_date: { value: '2026-11-14', confidence: 0.95, source: '2026-11-14' },
                supplier_name: { value: 'Acme Corp', confidence: 0.95, source: 'Acme Corp' },
                customer_name: { value: 'Beta LLC', confidence: 0.95, source: 'Beta LLC' },
                subtotal: { value: '95.00', confidence: 0.95, source: '95.00' },
                tax: { value: '5.00', confidence: 0.95, source: '5.00' },
                total: { value: '100.00', confidence: 0.95, source: '100.00' },
                currency: { value: 'USD', confidence: 0.95, source: 'USD' },
                line_items: [],
              },
            }),
          );
        } else if (urlPath === '/embed') {
          res.end(JSON.stringify({ dimension: 4, vectors: [[0.1, 0.2, 0.3, 0.4]] }));
        } else {
          res.writeHead(404);
          res.end('not found');
        }
      });
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    seenCalls.length = 0;
  });

  it('sends X-Internal-Token on /inspect, /parse, /segment, /extract and completes without 401', async () => {
    const tmpFile = path.join(os.tmpdir(), `ll-n02-${Date.now()}.pdf`);
    fs.writeFileSync(tmpFile, Buffer.from('%PDF-1.4\n%test'));

    const prevToken = process.env.INTERNAL_API_TOKEN;
    process.env.INTERNAL_API_TOKEN = SECRET;
    try {
      const config = {
        get: (k: string) => {
          if (k === 'processingServiceUrl') return baseUrl;
          if (k === 'internalApiToken') return SECRET;
          if (k === 'largePdfPageThreshold') return 20;
          if (k === 'queueConcurrency') return 2;
          return undefined;
        },
      } as unknown as ConfigService;

      const updatedStatuses: string[] = [];
      const mockClient = {
        query: jest.fn().mockImplementation(async (sql: string) => {
          if (sql.includes('INSERT INTO extractions')) return { rows: [{ id: 'ext-1' }] };
          return { rows: [] };
        }),
      };
      const mockDb = {
        query: jest.fn().mockImplementation(async (sql: string, params?: any[]) => {
          if (sql.includes('SELECT id, filename, stored_path')) {
            return {
              rows: [
                {
                  id: 'doc-1',
                  filename: 'inv.pdf',
                  stored_path: tmpFile,
                  sha256: 'abc123',
                  mime: 'application/pdf',
                },
              ],
            };
          }
          if (sql.includes('UPDATE documents') && sql.includes('SET status')) {
            updatedStatuses.push(params?.[1] || 'processing');
          }
          return { rows: [] };
        }),
        withTransaction: jest.fn().mockImplementation(async (fn: any) => fn(mockClient)),
      } as any;

      const mockValidation = {
        validateAndPersist: jest.fn().mockResolvedValue({ needsReview: false, issues: [] }),
      } as any;
      const mockSearch = {
        indexDocumentChunks: jest.fn().mockResolvedValue(undefined),
      } as any;
      const mockLogger = { log: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } as any;

      const jobs = new JobsService(config, mockDb, mockValidation, mockSearch, mockLogger);
      await (jobs as any).processDocument({
        id: 'job-1',
        attemptsMade: 0,
        opts: { attempts: 3 },
        data: { documentId: 'doc-1', requestId: 'req-trace-42' },
      });

      const paths = seenCalls.map((c) => c.path);
      expect(paths).toEqual(expect.arrayContaining(['/inspect', '/parse', '/segment', '/extract']));
      for (const call of seenCalls) {
        expect(call.token).toBe(SECRET);
        expect(call.requestId).toBe('req-trace-42');
      }
      expect(updatedStatuses).toContain('completed');
    } finally {
      fs.rmSync(tmpFile, { force: true });
      if (prevToken === undefined) delete process.env.INTERNAL_API_TOKEN;
      else process.env.INTERNAL_API_TOKEN = prevToken;
    }
  });

  it('SearchService sends X-Internal-Token on /embed', async () => {
    const prevToken = process.env.INTERNAL_API_TOKEN;
    process.env.INTERNAL_API_TOKEN = SECRET;
    try {
      const config = {
        get: (k: string) => {
          if (k === 'processingServiceUrl') return baseUrl;
          if (k === 'internalApiToken') return SECRET;
          if (k === 'qdrantUrl') return 'http://127.0.0.1:1';
          return undefined;
        },
      } as unknown as ConfigService;
      const mockDb = { query: jest.fn().mockResolvedValue({ rows: [] }) } as any;
      const mockLogger = { log: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } as any;
      const svc = new SearchService(mockDb, config, mockLogger);
      await svc.search({ q: 'invoice', mode: 'semantic' });

      const embedCalls = seenCalls.filter((c) => c.path === '/embed');
      expect(embedCalls.length).toBe(1);
      expect(embedCalls[0].token).toBe(SECRET);
    } finally {
      if (prevToken === undefined) delete process.env.INTERNAL_API_TOKEN;
      else process.env.INTERNAL_API_TOKEN = prevToken;
    }
  });

  it('has no raw fetch() calls to processing in jobs.service.ts', () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, '../src/modules/jobs/jobs.service.ts'),
      'utf8',
    );
    expect(src).not.toMatch(/\bfetch\s*\(/);
  });
});
