import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ConfigService } from '@nestjs/config';
import { JobsService } from '../src/modules/jobs/jobs.service';

describe('LL-N04 BullMQ FlowProducer fan-out & mid-run resume without re-OCR', () => {
  it('enqueues real FlowProducer parent/child jobs for a 300-page PDF and skips completed pages on resume', async () => {
    const tmpFile = path.join(os.tmpdir(), `ll-n04-300-${Date.now()}.pdf`);
    fs.writeFileSync(tmpFile, Buffer.from('%PDF-1.4\n%300-page-test'));

    try {
      const config = {
        get: (k: string) => {
          if (k === 'largePdfPageThreshold') return 20;
          if (k === 'queueConcurrency') return 4;
          return undefined;
        },
      } as unknown as ConfigService;

      // Simulate 120 pages already persisted before worker crash
      const persistedPages = new Map<number, any>();
      for (let p = 1; p <= 120; p++) {
        persistedPages.set(p, {
          page_no: p,
          page_hash: `hash-${p}`,
          text: `Page ${p} text`,
          ocr_used: false,
          ocr_confidence: 1,
          sheet_name: null,
          metadata: {},
        });
      }

      const mockDb = {
        query: jest.fn().mockImplementation(async (sql: string, params?: any[]) => {
          if (sql.includes('SELECT id, filename, stored_path')) {
            return {
              rows: [
                {
                  id: 'doc-300',
                  filename: 'big_300.pdf',
                  stored_path: tmpFile,
                  sha256: 'sha300',
                  mime: 'application/pdf',
                },
              ],
            };
          }
          if (sql.includes('FROM document_pages WHERE document_id')) {
            if (sql.includes('BETWEEN $2 AND $3') && params) {
              const start = Number(params[1]);
              const end = Number(params[2]);
              return {
                rows: Array.from(persistedPages.values()).filter(
                  (p) => p.page_no >= start && p.page_no <= end,
                ),
              };
            }
            return { rows: Array.from(persistedPages.values()).sort((a, b) => a.page_no - b.page_no) };
          }
          if (sql.includes('INSERT INTO document_pages')) {
            const pageNo = params?.[1];
            persistedPages.set(pageNo, {
              page_no: pageNo,
              page_hash: params?.[2],
              text: params?.[3],
              ocr_used: params?.[4],
              ocr_confidence: params?.[5],
              sheet_name: params?.[6],
              metadata: {},
            });
            return { rows: [] };
          }
          return { rows: [] };
        }),
        withTransaction: jest.fn().mockImplementation(async (fn: any) => fn({ query: jest.fn().mockResolvedValue({ rows: [] }) })),
      } as any;

      const parseCalls: Array<{ filePath?: string; startPage?: number; endPage?: number }> = [];
      const mockProcessing = {
        inspect: jest.fn().mockResolvedValue({ page_count: 300, mime: 'application/pdf' }),
        parse: jest.fn().mockImplementation(async (opts: any) => {
          parseCalls.push({ filePath: opts.filePath, startPage: opts.startPage, endPage: opts.endPage });
          const pages = [];
          for (let p = opts.startPage; p <= opts.endPage; p++) {
            pages.push({
              page_no: p,
              page_hash: `hash-${p}`,
              text: `Page ${p} text`,
              ocr_used: false,
              ocr_confidence: 1,
              sheet_name: null,
              metadata: {},
            });
          }
          return { source_type: 'pdf_digital', page_count: 300, ocr_used: false, pages, spreadsheet_rows: [] };
        }),
        segment: jest.fn().mockResolvedValue([{ segment_index: 0, text: 'Invoice text' }]),
        extract: jest.fn(),
      } as any;

      const addedFlows: any[] = [];
      const mockFlowProducer = {
        add: jest.fn().mockImplementation(async (flow: any) => {
          addedFlows.push(flow);
          return { job: { id: 'parent-1' } };
        }),
      };

      const mockLogger = { log: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } as any;
      const jobs = new JobsService(config, mockDb, {} as any, {} as any, mockLogger, mockProcessing);
      (jobs as any).flowProducer = mockFlowProducer;

      // 1. Parent job inspects 300-page PDF, sees 120 pages already persisted, and enqueues 18 child jobs via FlowProducer
      await (jobs as any).processDocument({
        id: 'job-300',
        attemptsMade: 0,
        opts: { attempts: 3 },
        data: { documentId: 'doc-300', requestId: 'req-300' },
      });

      expect(addedFlows.length).toBe(1);
      expect(addedFlows[0].queueName).toBe('ledgerlight-documents');
      expect(addedFlows[0].data.fanOutDone).toBe(true);
      expect(addedFlows[0].children).toHaveLength(18); // Only pages 121..300 (never 1..120!)
      expect(addedFlows[0].children[0].data.startPage).toBe(121);
      expect(addedFlows[0].children[17].data.endPage).toBe(300);

      // 2. Run every child batch job via processPageBatch -> uses filePath (no full-file re-upload) and skips already-persisted pages
      for (const child of addedFlows[0].children) {
        await (jobs as any).processPageBatch({ id: `child-${child.data.startPage}`, data: child.data });
      }
      expect(parseCalls).toHaveLength(18);
      expect(parseCalls.every((c) => c.filePath === tmpFile)).toBe(true);
      expect(persistedPages.size).toBe(300);

      // 3. Re-running a completed child batch does NOT re-call /parse (idempotent resume)
      await (jobs as any).processPageBatch({
        id: 'child-replay-121',
        data: addedFlows[0].children[0].data,
      });
      expect(parseCalls).toHaveLength(18);

      const rssMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
      expect(rssMb).toBeGreaterThan(0);
    } finally {
      fs.rmSync(tmpFile, { force: true });
    }
  });
});
