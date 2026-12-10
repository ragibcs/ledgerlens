import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UnrecoverableError } from 'bullmq';
import { ConfigService } from '@nestjs/config';
import { PatchExtractionDto } from '../src/modules/extraction/extraction.dto';
import { runValidationEngine } from '../src/modules/validation/validation.engine';
import { JobsService } from '../src/modules/jobs/jobs.service';

describe('LL-N03 Invalid calendar date handling', () => {
  it.each(['2026-13-70', '2025-02-30', '0000-00-00', '2025-04-31'])(
    'PatchExtractionDto rejects invalid calendar date %s (HTTP 400)',
    async (badDate) => {
      const dto = plainToInstance(PatchExtractionDto, { invoice_date: badDate });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0].property).toBe('invoice_date');
    },
  );

  it.each(['2026-11-14', '2024-02-29'])('PatchExtractionDto accepts valid calendar date %s', async (goodDate) => {
    const dto = plainToInstance(PatchExtractionDto, { invoice_date: goodDate });
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
  });

  it('runValidationEngine flags INVALID_DATE when OCR date was nulled but raw source exists', () => {
    const res = runValidationEngine(
      {
        invoice_number: { value: 'SCN-4101', confidence: 0.9, source: 'SCN-4101' },
        invoice_date: { value: null, confidence: 0.35, source: 'Date: 2026-13-70' },
        supplier_name: { value: 'Acme', confidence: 0.9, source: 'Acme' },
        customer_name: { value: 'Beta', confidence: 0.9, source: 'Beta' },
        subtotal: { value: '100.00', confidence: 0.9, source: '100.00' },
        tax: { value: '0.00', confidence: 0.9, source: '0.00' },
        total: { value: '100.00', confidence: 0.9, source: '100.00' },
        currency: { value: 'USD', confidence: 0.9, source: 'USD' },
        line_items: [],
      },
      { tolerance: '0.01', lowConfidenceThreshold: 0.75 },
    );
    expect(res.needsReview).toBe(true);
    expect(res.issues.some((i) => i.code === 'INVALID_DATE' && i.field === 'invoice_date')).toBe(true);
  });

  it('JobsService classifies Postgres 22xxx data exceptions as UnrecoverableError (no retries)', async () => {
    const config = { get: () => undefined } as unknown as ConfigService;
    const pgErr: any = new Error('date/time field value out of range: "2026-13-70"');
    pgErr.code = '22008';

    const mockDb = {
      query: jest.fn().mockImplementation(async (sql: string) => {
        if (sql.includes('SELECT id, filename, stored_path')) {
          throw pgErr;
        }
        return { rows: [] };
      }),
      withTransaction: jest.fn(),
    } as any;
    const mockLogger = { log: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } as any;
    const jobs = new JobsService(config, mockDb, {} as any, {} as any, mockLogger);

    await expect(
      (jobs as any).processDocument({
        id: 'job-n03',
        attemptsMade: 0,
        opts: { attempts: 3 },
        data: { documentId: 'doc-n03' },
      }),
    ).rejects.toBeInstanceOf(UnrecoverableError);
  });
});
