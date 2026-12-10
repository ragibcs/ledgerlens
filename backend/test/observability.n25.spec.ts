import * as fs from 'fs';
import * as path from 'path';
import { StructuredLogger } from '../src/common/logger/structured-logger.service';

describe('LL-N25 Observability: log secret redaction & alert metric consistency', () => {
  it('redacts Bearer tokens, API keys, cookies, and sensitive context fields from JSON logs', () => {
    const lines: string[] = [];
    const spy = jest.spyOn(process.stdout, 'write').mockImplementation(((chunk: any) => {
      lines.push(String(chunk));
      return true;
    }) as any);

    try {
      const logger = new StructuredLogger();
      logger.log('Request failed with Bearer eyJhbGciOiJIUzI1NiJ9.abc.def and key sk-ant-secret1234567890', {
        request_id: 'req-99',
        authorization: 'Bearer topsecret',
        password: 'MySecretPassword123!',
        x_internal_token: 'internal-secret-tok',
        cookie: 'll_session=secretjwtvalue',
      });

      expect(lines).toHaveLength(1);
      const raw = lines[0];
      expect(raw).not.toContain('eyJhbGciOiJIUzI1NiJ9');
      expect(raw).not.toContain('sk-ant-secret1234567890');
      expect(raw).not.toContain('MySecretPassword123!');
      expect(raw).not.toContain('internal-secret-tok');
      expect(raw).not.toContain('secretjwtvalue');

      const parsed = JSON.parse(raw);
      expect(parsed.request_id).toBe('req-99');
      expect(parsed.authorization).toBe('[REDACTED]');
      expect(parsed.password).toBe('[REDACTED]');
      expect(parsed.x_internal_token).toBe('[REDACTED]');
      expect(parsed.cookie).toBe('[REDACTED]');
    } finally {
      spy.mockRestore();
    }
  });

  it('every Ledgerlight Prometheus metric referenced in ops/alerts.yml is registered in health.controller.ts', () => {
    const alertsYaml = fs.readFileSync(path.resolve(__dirname, '../../ops/alerts.yml'), 'utf8');
    const healthSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/modules/health/health.controller.ts'),
      'utf8',
    );
    const matches = alertsYaml.match(/ledgerlight_[a-z0-9_]+/g) || [];
    const uniqueMetrics = Array.from(new Set(matches));
    expect(uniqueMetrics.length).toBeGreaterThan(0);
    for (const metric of uniqueMetrics) {
      expect(healthSrc).toContain(metric);
    }
  });
});
