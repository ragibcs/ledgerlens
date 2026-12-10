import { ConfigService } from '@nestjs/config';
import { JobsService } from '../src/modules/jobs/jobs.service';

describe('LL-R01 Large-PDF parallel fan-out and page-level resume', () => {
  it('computes bounded page ranges and skips already-persisted pages on resume for a 300-page PDF', () => {
    const svc = new JobsService(
      { get: () => 20 } as unknown as ConfigService,
      { query: jest.fn() } as any,
      {} as any,
      {} as any,
      { log: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } as any,
    );

    const completedPages = new Set<number>();
    for (let p = 1; p <= 120; p++) completedPages.add(p);

    const ranges = svc.planPageBatches(300, 10, completedPages);
    // Pages 1..120 already persisted -> resume starts at 121..300 (18 batches of 10)
    expect(ranges.length).toBe(18);
    expect(ranges[0]).toEqual({ startPage: 121, endPage: 130 });
    expect(ranges[ranges.length - 1]).toEqual({ startPage: 291, endPage: 300 });
  });

  it('assigns higher queue priority (lower number) to small invoices than huge PDFs (LL-R08)', () => {
    const svc = new JobsService(
      { get: () => 20 } as unknown as ConfigService,
      { query: jest.fn() } as any,
      {} as any,
      {} as any,
      { log: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } as any,
    );
    expect(svc.computeJobPriority(1)).toBeLessThan(svc.computeJobPriority(300));
  });
});
