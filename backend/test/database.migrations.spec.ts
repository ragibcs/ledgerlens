import { ConfigService } from '@nestjs/config';
import { DatabaseService } from '../src/database/database.service';

describe('LL-B04 DatabaseService migrations and fail-fast', () => {
  const makeConfig = (nodeEnv: string) =>
    ({
      get: (key: string) => {
        if (key === 'nodeEnv') return nodeEnv;
        if (key === 'databaseUrl') return 'postgresql://localhost:5432/test';
        return undefined;
      },
    }) as unknown as ConfigService;

  const mockLogger = { log: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } as any;

  it('throws in production when DB connection or migrations fail (fail-fast)', async () => {
    const prevSkip = process.env.SKIP_DB_INIT;
    delete process.env.SKIP_DB_INIT;
    try {
      const svc = new DatabaseService(makeConfig('production'), mockLogger);
      (svc as any).pool = {
        query: jest.fn().mockRejectedValue(new Error('ECONNREFUSED')),
        end: jest.fn(),
      };
      await expect(svc.onModuleInit()).rejects.toThrow(/ECONNREFUSED/);
    } finally {
      if (prevSkip !== undefined) process.env.SKIP_DB_INIT = prevSkip;
    }
  });

  it('acquires advisory lock, applies unapplied migrations in order, skips applied ones, and unlocks', async () => {
    const svc = new DatabaseService(makeConfig('development'), mockLogger);
    const applied = new Set<string>();
    const calls: string[] = [];

    const mockClient = {
      query: jest.fn().mockImplementation(async (sql: string, params?: unknown[]) => {
        const trimmed = sql.trim();
        calls.push(trimmed.split('\n')[0]);
        if (trimmed.startsWith('SELECT version FROM schema_migrations')) {
          return { rows: Array.from(applied).map((v) => ({ version: v })), rowCount: applied.size };
        }
        if (trimmed.startsWith('INSERT INTO schema_migrations') && params?.[0]) {
          applied.add(String(params[0]));
        }
        return { rows: [], rowCount: 0 };
      }),
      release: jest.fn(),
    };

    (svc as any).pool = {
      connect: jest.fn().mockResolvedValue(mockClient),
      query: jest.fn(),
      end: jest.fn(),
    };

    const firstCount = await svc.runMigrations();
    expect(firstCount).toBeGreaterThanOrEqual(2);
    expect(calls.some((c) => c.includes('pg_advisory_lock'))).toBe(true);
    expect(calls.some((c) => c.includes('pg_advisory_unlock'))).toBe(true);
    expect(applied.has('001_initial.sql')).toBe(true);
    expect(applied.has('002_auth_must_change_password.sql')).toBe(true);

    // Second run must be idempotent (0 newly applied)
    const secondCount = await svc.runMigrations();
    expect(secondCount).toBe(0);
  });
});
