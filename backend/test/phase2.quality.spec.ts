import { ProcessingClientError } from '../src/common/clients/processing.client';
import { DocumentsService } from '../src/modules/documents/documents.service';
import { ExtractionService } from '../src/modules/extraction/extraction.service';
import { classifyJobError } from '../src/modules/jobs/jobs.service';
import { runValidationEngine } from '../src/modules/validation/validation.engine';

describe('Phase 2 Data & Pipeline Quality (LL-N10, LL-N11, LL-N12, LL-N13)', () => {
  describe('LL-N10 & LL-N11: Human edit clears stale pin/confidence + append-only versions & restore', () => {
    it('extract (v1) -> edit (v2) -> edit (v3) -> restore v1 (v4) preserves history and clears pin on manual edit', async () => {
      const extractions: any[] = [
        {
          id: 'ext-v1',
          document_id: 'doc-1',
          segment_index: 0,
          is_current: true,
          version: 1,
          invoice_no: 'INV-100',
          invoice_date: '2026-11-14',
          supplier: 'Atlas Freight',
          customer: 'Beta LLC',
          subtotal: '600.0000',
          tax: '30.0000',
          total: '630.0000',
          currency: 'USD',
          raw_json: {
            tax: { value: '30.0000', confidence: 0.91, source: 'Tax: 30.00' },
            total: { value: '630.0000', confidence: 0.95, source: 'Total: 630.00' },
          },
          field_confidence: {
            invoice_number: 0.95,
            invoice_date: 0.95,
            supplier_name: 0.95,
            customer_name: 0.95,
            subtotal: 0.95,
            tax: 0.91,
            total: 0.95,
            currency: 0.95,
          },
          source_snippets: {
            invoice_number: 'INV-100',
            invoice_date: '2026-11-14',
            supplier_name: 'Atlas Freight',
            customer_name: 'Beta LLC',
            subtotal: '600.00',
            tax: 'Tax: 30.00',
            total: 'Total: 630.00',
            currency: 'USD',
          },
          overall_confidence: '0.94',
          llm_provider: 'heuristic',
          llm_model: 'regex-v1',
          needs_review: false,
          updated_at: new Date().toISOString(),
        },
      ];
      const corrections: any[] = [];
      let nextSeq = 2;

      const runQuery = async (sql: string, params: any[] = []) => {
        if (sql.includes('SELECT sha256 FROM documents')) {
          return { rowCount: 1, rows: [{ sha256: 'sha-1' }] };
        }
        if (sql.includes('FROM extractions') && sql.includes('is_current = TRUE')) {
          const cur = extractions.find((e) => e.is_current);
          return { rowCount: cur ? 1 : 0, rows: cur ? [cur] : [] };
        }
        if (sql.includes('FROM extractions') && sql.includes('version = $3')) {
          const target = extractions.find((e) => e.version === params[2]);
          return { rowCount: target ? 1 : 0, rows: target ? [target] : [] };
        }
        if (sql.includes('UPDATE extractions SET is_current = FALSE')) {
          const row = extractions.find((e) => e.id === params[0]);
          if (row) row.is_current = false;
          return { rowCount: 1, rows: [] };
        }
        if (sql.includes('INSERT INTO extractions')) {
          const id = `ext-v${nextSeq++}`;
          extractions.push({
            id,
            document_id: params[0],
            segment_index: params[1],
            is_current: true,
            version: params[2],
            invoice_no: params[3],
            invoice_date: params[4],
            supplier: params[5],
            customer: params[6],
            subtotal: params[7],
            tax: params[8],
            total: params[9],
            currency: params[10],
            raw_json: JSON.parse(params[11]),
            field_confidence: JSON.parse(params[12]),
            source_snippets: JSON.parse(params[13]),
            llm_provider: params[14],
            llm_model: params[15],
            overall_confidence: '0.95',
            needs_review: false,
            updated_at: new Date().toISOString(),
          });
          return { rowCount: 1, rows: [{ id }] };
        }
        if (sql.includes('INSERT INTO corrections')) {
          corrections.push({
            id: `corr-${corrections.length + 1}`,
            extraction_id: params[0],
            field: params[1],
            old_value: params[2],
            new_value: params[3],
            reason: params[4],
            user_id: params[5],
          });
          return { rowCount: 1, rows: [] };
        }
        if (sql.includes('FROM corrections')) {
          return { rowCount: corrections.length, rows: corrections };
        }
        return { rowCount: 0, rows: [] };
      };

      const mockDb = {
        query: jest.fn(runQuery),
        withTransaction: jest.fn(async (fn: any) => fn({ query: runQuery })),
      } as any;
      const mockValidation = {
        validateAndPersist: jest.fn().mockResolvedValue({ needsReview: false, issues: [] }),
      } as any;

      const svc = new ExtractionService(mockDb, mockValidation);

      // Edit 1 (v1 -> v2): change tax 30.0000 -> 125.00
      const v2 = await svc.patchExtraction('doc-1', { tax: '125.00', expectedVersion: 1 }, 'reviewer-1');
      expect(v2.version).toBe(2);
      expect(v2.fields.tax.value).toBe('125.00');
      expect(v2.fields.tax.confidence).toBeNull(); // LL-N10: NOT 1.0 (100%)
      expect(v2.fields.tax.source).toBeNull(); // LL-N10: stale "Tax: 30.00" pin dropped!
      expect(v2.fields.tax.editedBy).toBe('reviewer-1');
      expect(v2.fields.subtotal.source).toBe('600.00'); // untouched field keeps its pin
      expect(extractions).toHaveLength(2); // LL-N11: v1 row preserved with is_current=false
      expect(extractions[0].is_current).toBe(false);

      // Edit 2 (v2 -> v3): change total 630.0000 -> 725.00
      const v3 = await svc.patchExtraction('doc-1', { total: '725.00', expectedVersion: 2 }, 'reviewer-1');
      expect(v3.version).toBe(3);
      expect(v3.fields.total.value).toBe('725.00');
      expect(extractions).toHaveLength(3);

      // Restore v1 (v3 -> v4)
      const v4 = await svc.restoreVersion('doc-1', 1, 'reviewer-1');
      expect(v4.version).toBe(4);
      expect(v4.fields.tax.value).toBe('30.0000');
      expect(v4.fields.total.value).toBe('630.0000');
      expect(v4.fields.tax.source).toBe('Tax: 30.00');
      expect(extractions).toHaveLength(4);
    });

    it('validation engine does not emit LOW_CONFIDENCE for human-edited fields with confidence=null', () => {
      const res = runValidationEngine(
        {
          invoice_number: { value: 'INV-1', confidence: 0.95, source: 'INV-1' },
          invoice_date: { value: '2026-11-14', confidence: 0.95, source: '2026-11-14' },
          supplier_name: { value: 'Acme', confidence: 0.95, source: 'Acme' },
          customer_name: { value: 'Beta', confidence: 0.95, source: 'Beta' },
          subtotal: { value: '600.00', confidence: 0.95, source: '600.00' },
          tax: { value: '125.00', confidence: null, source: null },
          total: { value: '725.00', confidence: null, source: null },
          currency: { value: 'USD', confidence: 0.95, source: 'USD' },
          line_items: [],
        },
        { tolerance: '0.01', lowConfidenceThreshold: 0.75 },
      );
      expect(res.issues.filter((i) => i.code === 'LOW_CONFIDENCE')).toHaveLength(0);
    });
  });

  describe('LL-N12: Table-driven retry vs UnrecoverableError classification', () => {
    const cases: Array<{ name: string; err: unknown; expectedPermanent: boolean; expectedRetryAfter?: number }> = [
      { name: 'corrupt PDF', err: new Error('Corrupted PDF xref table'), expectedPermanent: true },
      { name: 'encrypted PDF', err: new Error('PDF is password-protected'), expectedPermanent: true },
      { name: 'unsupported mime', err: new Error('Unsupported file type'), expectedPermanent: true },
      { name: 'Postgres 22008 date out of range', err: Object.assign(new Error('date out of range'), { code: '22008' }), expectedPermanent: true },
      { name: 'Postgres 23505 unique violation', err: Object.assign(new Error('duplicate key'), { code: '23505' }), expectedPermanent: true },
      { name: 'Processing HTTP 400', err: new ProcessingClientError('/parse', 400, 'bad'), expectedPermanent: true },
      { name: 'Processing HTTP 401', err: new ProcessingClientError('/parse', 401, 'unauth'), expectedPermanent: true },
      { name: 'Processing HTTP 403', err: new ProcessingClientError('/extract', 403, 'forbidden'), expectedPermanent: true },
      { name: 'Processing HTTP 422', err: new ProcessingClientError('/parse', 422, 'corrupt'), expectedPermanent: true },
      { name: 'Processing HTTP 408 timeout', err: new ProcessingClientError('/extract', 408, 'timeout'), expectedPermanent: false },
      { name: 'Processing HTTP 429 with Retry-After', err: new ProcessingClientError('/extract', 429, 'rate limit', 30), expectedPermanent: false, expectedRetryAfter: 30 },
      { name: 'Processing HTTP 503', err: new ProcessingClientError('/extract', 503, 'upstream down'), expectedPermanent: false },
      { name: 'TimeoutError', err: Object.assign(new Error('timed out'), { name: 'TimeoutError' }), expectedPermanent: false },
    ];

    it.each(cases)('$name -> permanent=$expectedPermanent', ({ err, expectedPermanent, expectedRetryAfter }) => {
      const res = classifyJobError(err);
      expect(res.permanent).toBe(expectedPermanent);
      if (expectedRetryAfter !== undefined) {
        expect(res.retryAfterSeconds).toBe(expectedRetryAfter);
      }
    });
  });

  describe('LL-N13: Dashboard pipeline.indexed counts index_status=indexed only', () => {
    it('reports indexed=0 and indexFailed=3 when Qdrant indexing failed', async () => {
      let pipelineSql = '';
      const mockDb = {
        query: jest.fn().mockImplementation(async (sql: string) => {
          if (sql.includes('index_failed')) {
            pipelineSql = sql;
            return {
              rows: [{ ingest: '0', read: '0', extract: '0', validate: '0', indexed: '0', index_failed: '3' }],
            };
          }
          if (sql.includes('COUNT(*)::text AS total')) {
            return { rows: [{ total: '3', processed: '3', needs_review: '0', failed: '0', queued: '0' }] };
          }
          return { rows: [] };
        }),
      } as any;
      const mockJobs = { getQueueStats: jest.fn().mockResolvedValue({ healthy: true, workers: 1 }) } as any;
      const svc = new DocumentsService(mockDb, { get: () => undefined } as any, mockJobs);
      const summary = await svc.getDashboardSummary();
      expect(pipelineSql).toContain("index_status = 'indexed'");
      expect(summary.pipeline.indexed).toBe(0);
      expect(summary.pipeline.indexFailed).toBe(3);
    });
  });
});
