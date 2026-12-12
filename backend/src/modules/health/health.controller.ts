import {
  Controller,
  Get,
  Headers,
  Optional,
  Res,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiTags } from '@nestjs/swagger';
import * as crypto from 'crypto';
import { Response } from 'express';
import * as promClient from 'prom-client';
import { ProcessingClient } from '../../common/clients/processing.client';
import { DatabaseService } from '../../database/database.service';
import { Public } from '../auth/auth.guard';
import { JobsService } from '../jobs/jobs.service';

const registry = new promClient.Registry();
promClient.collectDefaultMetrics({ register: registry });

const docsGauge = new promClient.Gauge({
  name: 'ledgerlight_documents_total',
  help: 'Total documents grouped by status',
  labelNames: ['status'],
  registers: [registry],
});

function timingSafeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

@ApiTags('Health')
@Public()
@Controller()
export class HealthController {
  private readonly startedAt = Date.now();

  private readonly processing: ProcessingClient;

  constructor(
    private readonly db: DatabaseService,
    private readonly config: ConfigService,
    private readonly jobs: JobsService,
    @Optional() processingClient?: ProcessingClient,
  ) {
    this.processing = processingClient ?? new ProcessingClient(config);
  }

  @Get('health/live')
  live() {
    return {
      status: 'ok',
      uptimeSeconds: Math.floor((Date.now() - this.startedAt) / 1000),
    };
  }

  @Get('health')
  health() {
    return this.live();
  }

  @Get('health/ready')
  async ready() {
    let postgresUp = false;
    try {
      await this.db.query('SELECT 1');
      postgresUp = true;
    } catch {
      // postgresUp stays false
    }

    const queueStats = await this.jobs.getQueueStats();
    const redisUp = queueStats.status !== 'unavailable';

    const processingUp = await this.processing.health();

    let qdrantUp = false;
    try {
      const qdrantUrl = this.config.get<string>('qdrantUrl') || 'http://localhost:6333';
      const resp = await fetch(`${qdrantUrl}/healthz`, { signal: AbortSignal.timeout(3000) });
      qdrantUp = resp.ok;
    } catch {
      // qdrantUp stays false
    }

    const dependencies = {
      postgres: postgresUp ? 'up' : 'down',
      redis: redisUp ? 'up' : 'down',
      processing: processingUp ? 'up' : 'down',
      qdrant: qdrantUp ? 'up' : 'down',
    };

    const allReady = postgresUp && redisUp && processingUp && qdrantUp;
    if (!allReady) {
      throw new ServiceUnavailableException({
        code: 'DEPENDENCIES_UNHEALTHY',
        message: 'One or more required dependencies are unavailable.',
        details: { dependencies },
      });
    }

    return {
      status: 'ready',
      uptimeSeconds: Math.floor((Date.now() - this.startedAt) / 1000),
      dependencies,
    };
  }

  @Get('metrics')
  async metrics(@Headers('x-metrics-token') providedToken: string | undefined, @Res() res: Response) {
    const expectedToken = this.config.get<string>('metricsToken');
    if (!expectedToken || !providedToken || !timingSafeEquals(providedToken, expectedToken)) {
      throw new UnauthorizedException({
        code: 'METRICS_UNAUTHORIZED',
        message: 'Valid X-Metrics-Token header is required.',
      });
    }

    try {
      const counts = await this.db.query<{ status: string; count: string }>(
        'SELECT status, COUNT(*)::text AS count FROM documents GROUP BY status',
      );
      docsGauge.reset();
      for (const r of counts.rows) {
        docsGauge.set({ status: r.status }, Number(r.count));
      }
    } catch {
      // keep serving process metrics if DB is temporarily unreachable
    }

    res.setHeader('Content-Type', registry.contentType);
    res.send(await registry.metrics());
  }
}
