import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HealthController } from '../src/modules/health/health.controller';

describe('LL-B05 HealthController live/ready and protected Prometheus metrics', () => {
  const makeController = (opts: { dbOk?: boolean; redisOk?: boolean; metricsToken?: string }) => {
    const db = {
      query: opts.dbOk === false ? jest.fn().mockRejectedValue(new Error('pg down')) : jest.fn().mockResolvedValue({ rows: [] }),
    } as any;
    const config = {
      get: (k: string) => {
        if (k === 'processingServiceUrl') return 'http://processing:8000';
        if (k === 'qdrantUrl') return 'http://qdrant:6333';
        if (k === 'metricsToken') return opts.metricsToken ?? 'secret-metrics-token';
        return undefined;
      },
    } as unknown as ConfigService;
    const jobs = {
      getQueueStats: jest.fn().mockResolvedValue({
        healthy: opts.redisOk !== false,
        status: opts.redisOk !== false ? 'healthy' : 'unavailable',
        workers: opts.redisOk !== false ? 1 : 0,
      }),
    } as any;

    return new (HealthController as any)(db, config, jobs);
  };

  it('live() returns ok without leaking llmProviders', () => {
    const ctrl = makeController({});
    const res = ctrl.live();
    expect(res.status).toBe('ok');
    expect(res).not.toHaveProperty('llmProviders');
  });

  it('ready() throws 503 ServiceUnavailableException when Redis is down', async () => {
    const ctrl = makeController({ dbOk: true, redisOk: false });
    await expect(ctrl.ready()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('metrics() rejects unauthorized callers without valid X-Metrics-Token', async () => {
    const ctrl = makeController({ metricsToken: 'top-secret' });
    const mockRes = { setHeader: jest.fn(), send: jest.fn() } as any;
    await expect(ctrl.metrics(undefined, mockRes)).rejects.toThrow();
  });
});
