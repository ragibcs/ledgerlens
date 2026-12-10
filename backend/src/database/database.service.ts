import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';
import * as fs from 'fs';
import * as path from 'path';
import { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import { StructuredLogger } from '../common/logger/structured-logger.service';

const MIGRATION_ADVISORY_LOCK_ID = 84729103;

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly pool: Pool;

  constructor(
    private readonly config: ConfigService,
    private readonly logger: StructuredLogger,
  ) {
    this.pool = new Pool({
      connectionString: this.config.get<string>('databaseUrl'),
      max: 20,
      idleTimeoutMillis: 30000,
    });
  }

  async onModuleInit(): Promise<void> {
    if (process.env.SKIP_DB_INIT === 'true') {
      return;
    }
    const isProd = (this.config.get<string>('nodeEnv') || process.env.NODE_ENV) === 'production';
    try {
      await this.pool.query('SELECT 1');
      await this.runMigrations();
      await this.seedDefaultAdmin();
    } catch (err) {
      if (isProd) {
        this.logger.error(
          `FATAL: Database initialization or migration failed in production: ${(err as Error).message}`,
          (err as Error).stack,
          'DatabaseService',
        );
        throw err;
      }
      this.logger.warn(`Database init deferred in dev: ${(err as Error).message}`, 'DatabaseService');
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }

  async query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params: unknown[] = [],
  ): Promise<QueryResult<T>> {
    return this.pool.query<T>(text, params);
  }

  async withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const res = await fn(client);
      await client.query('COMMIT');
      return res;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Apply versioned SQL migrations from backend/migrations/ safely across multiple replicas
   * using a Postgres advisory lock and schema_migrations ledger.
   */
  async runMigrations(): Promise<number> {
    const migrationsDir = path.resolve(process.cwd(), 'migrations');
    if (!fs.existsSync(migrationsDir)) {
      throw new Error(`Migrations directory not found at ${migrationsDir}`);
    }

    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort((a, b) => a.localeCompare(b));

    const client = await this.pool.connect();
    let appliedCount = 0;
    try {
      await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_ADVISORY_LOCK_ID]);
      await client.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          version VARCHAR(255) PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);

      const existingRes = await client.query<{ version: string }>(
        'SELECT version FROM schema_migrations',
      );
      const applied = new Set(existingRes.rows.map((r) => r.version));

      for (const file of files) {
        if (applied.has(file)) continue;
        const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
        await client.query('BEGIN');
        try {
          await client.query(sql);
          await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
          await client.query('COMMIT');
          appliedCount += 1;
          this.logger.log(`Applied migration ${file}`, 'DatabaseService');
        } catch (migErr) {
          await client.query('ROLLBACK');
          throw new Error(`Migration ${file} failed: ${(migErr as Error).message}`, { cause: migErr });
        }
      }
      return appliedCount;
    } finally {
      try {
        await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_ADVISORY_LOCK_ID]);
      } catch {
        // ignore unlock failure on closed connection
      }
      client.release();
    }
  }

  private async seedDefaultAdmin(): Promise<void> {
    const email = this.config.get<string>('seedAdminEmail') || 'admin@ledgerlight.local';
    const password = this.config.get<string>('seedAdminPassword') || 'ChangeMe123!';
    const existing = await this.pool.query('SELECT id FROM users WHERE email = $1', [email]);
    if (existing.rowCount === 0) {
      const hash = await bcrypt.hash(password, 12);
      await this.pool.query(
        `INSERT INTO users (email, password_hash, full_name, role, must_change_password)
         VALUES ($1, $2, $3, 'admin', TRUE)
         ON CONFLICT (email) DO NOTHING`,
        [email, hash, 'Ledgerlight Admin'],
      );
      this.logger.log(`Seeded initial admin account: ${email}`, 'DatabaseService');
    }
  }
}
