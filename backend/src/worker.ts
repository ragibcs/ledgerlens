import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { StructuredLogger } from './common/logger/structured-logger.service';

/**
 * LL-R02: Standalone BullMQ Worker entrypoint so workers can scale and restart
 * independently of the HTTP API servers.
 */
async function bootstrapWorker() {
  process.env.DISABLE_WORKERS = 'false';
  const logger = new StructuredLogger();
  const app = await NestFactory.createApplicationContext(AppModule, { logger });
  app.enableShutdownHooks();
  logger.log('Ledgerlight standalone BullMQ worker started', 'WorkerBootstrap');
}

bootstrapWorker().catch((err) => {
  process.stderr.write(`Worker fatal error: ${err?.stack || err}\n`);
  process.exit(1);
});
