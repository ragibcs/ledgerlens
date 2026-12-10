import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';
import * as fs from 'fs';
import * as path from 'path';
import { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import { StructuredLogger } from '../common/logger/structured-logger.service';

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
    try {
      await this.pool.query('SELECT 1');
      await this.ensureSchema();
      await this.seedDefaultAdmin();
    } catch (err) {
      this.logger.warn(`Database init deferred or unavailable: ${(err as Error).message}`, 'DatabaseService');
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

  private async ensureSchema(): Promise<void> {
    const candidates = [
      path.resolve(process.cwd(), 'migrations/001_initial.sql'),
      path.resolve(process.cwd(), '../docs/schema.sql'),
    ];
    for (const schemaPath of candidates) {
      if (fs.existsSync(schemaPath)) {
        const sql = fs.readFileSync(schemaPath, 'utf8');
        await this.pool.query(sql);
        return;
      }
    }
    this.logger.warn('No SQL schema migration file found in migrations/ or ../docs/', 'DatabaseService');
  }

  private async seedDefaultAdmin(): Promise<void> {
    const email = this.config.get<string>('seedAdminEmail') || 'admin@ledgerlight.local';
    const password = this.config.get<string>('seedAdminPassword') || 'ChangeMe123!';
    const existing = await this.pool.query('SELECT id FROM users WHERE email = $1', [email]);
    if (existing.rowCount === 0) {
      const hash = await bcrypt.hash(password, 10);
      await this.pool.query(
        `INSERT INTO users (email, password_hash, full_name, role, must_change_password)
         VALUES ($1, $2, $3, 'admin', TRUE)
         ON CONFLICT (email) DO NOTHING`,
        [email, hash, 'Ledgerlight Admin'],
      );
      this.logger.log(`Seeded default admin account: ${email}`, 'DatabaseService');
    }
  }
}
