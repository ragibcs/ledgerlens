import { ConfigService } from '@nestjs/config';
import { JobsService, sanitizePgJson, sanitizePgText } from '../src/modules/jobs/jobs.service';

describe('LL-B02 JobsService.getQueueStats', () => {
  const makeService = () =>
    new JobsService(
      { get: jest.fn().mockReturnValue(4) } as unknown as ConfigService,
      { query: jest.fn() } as any,
      {} as any,
      {} as any,
      { log: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } as any,
    );

  it('reports unhealthy/unavailable with 0 workers when queue is not initialized', async () => {
    const svc = makeService();
    const stats = await svc.getQueueStats();
    expect(stats.healthy).toBe(false);
    expect(stats.workers).toBe(0);
    expect(stats.status).toBe('unavailable');
  });

  it('reports degraded when Redis is up but 0 BullMQ workers are connected', async () => {
    const svc = makeService();
    (svc as any).queue = {
      getJobCounts: jest.fn().mockResolvedValue({ waiting: 2, active: 0, completed: 5, failed: 0, delayed: 0 }),
      getWorkers: jest.fn().mockResolvedValue([]),
      client: Promise.resolve({ ping: jest.fn().mockResolvedValue('PONG') }),
    };
    const stats = await svc.getQueueStats();
    expect(stats.healthy).toBe(false);
    expect(stats.status).toBe('degraded');
    expect(stats.workers).toBe(0);
  });

  it('reports healthy with real worker count when Redis responds PONG and workers are online', async () => {
    const svc = makeService();
    (svc as any).queue = {
      getJobCounts: jest.fn().mockResolvedValue({ waiting: 0, active: 1, completed: 10, failed: 0, delayed: 0 }),
      getWorkers: jest.fn().mockResolvedValue([{ id: 'w1' }, { id: 'w2' }]),
      client: Promise.resolve({ ping: jest.fn().mockResolvedValue('PONG') }),
    };
    const stats = await svc.getQueueStats();
    expect(stats.healthy).toBe(true);
    expect(stats.status).toBe('healthy');
    expect(stats.workers).toBe(2);
    expect(stats.stalled).toBe(0);
  });

  it('sanitizes PostgreSQL-disallowed NUL and C0 control bytes in text and nested JSONB payloads', () => {
    expect(sanitizePgText('hello\u0000world\u0001\tline\nnext')).toBe('helloworld\tline\nnext');
    expect(sanitizePgText(null)).toBe('');
    const sanitized = sanitizePgJson({
      words: [{ text: '\u0000m\u0001', bbox: [1, 2, 3, 4] }],
      note: 'pdfTeX\u0000math',
      count: 11,
    });
    expect(sanitized).toEqual({
      words: [{ text: 'm', bbox: [1, 2, 3, 4] }],
      note: 'pdfTeXmath',
      count: 11,
    });
    expect(JSON.stringify(sanitized)).not.toContain('\\u0000');
  });
});
