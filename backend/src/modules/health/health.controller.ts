import { Controller, Get } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiTags } from '@nestjs/swagger';
import { DatabaseService } from '../../database/database.service';

@ApiTags('Health')
@Controller()
export class HealthController {
  private readonly startedAt = Date.now();

  constructor(
    private readonly db: DatabaseService,
    private readonly config: ConfigService,
  ) {}

  @Get('health')
  async health() {
    let dbOk = false;
    try {
      await this.db.query('SELECT 1');
      dbOk = true;
    } catch {
      dbOk = false;
    }

    let processingProviders: unknown[] = [];
    let processingOk = false;
    try {
      const pyUrl = this.config.get<string>('processingServiceUrl') || 'http://localhost:8000';
      const resp = await fetch(`${pyUrl}/health`);
      if (resp.ok) {
        const body = (await resp.json()) as { providers?: unknown[] };
        processingOk = true;
        processingProviders = body.providers || [];
      }
    } catch {
      processingOk = false;
    }

    return {
      status: dbOk ? 'ok' : 'degraded',
      uptimeSeconds: Math.floor((Date.now() - this.startedAt) / 1000),
      dependencies: {
        postgres: dbOk ? 'up' : 'down',
        processing: processingOk ? 'up' : 'down',
      },
      llmProviders: processingProviders,
    };
  }

  @Get('metrics')
  async metrics() {
    const uptime = Math.floor((Date.now() - this.startedAt) / 1000);
    let docCounts = { total: 0, failed: 0, needs_review: 0, completed: 0 };
    try {
      const res = await this.db.query<{ status: string; count: string }>(
        'SELECT status, COUNT(*)::text AS count FROM documents GROUP BY status',
      );
      for (const r of res.rows) {
        const n = Number(r.count);
        docCounts.total += n;
        if (r.status === 'failed') docCounts.failed = n;
        if (r.status === 'needs_review') docCounts.needs_review = n;
        if (r.status === 'completed' || r.status === 'approved') docCounts.completed += n;
      }
    } catch {
      // ignore if db offline
    }

    return {
      uptime_seconds: uptime,
      memory_rss_bytes: process.memoryUsage().rss,
      documents: docCounts,
    };
  }
}
