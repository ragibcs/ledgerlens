import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import * as crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { ApiExceptionFilter } from './common/filters/api-exception.filter';
import { StructuredLogger } from './common/logger/structured-logger.service';
import { createCsrfOriginMiddleware } from './common/middleware/csrf-origin.middleware';

async function bootstrap() {
  const logger = new StructuredLogger();
  const app = await NestFactory.create(AppModule, { logger });
  const config = app.get(ConfigService);

  // LL-S09 / LL-R02: Enable graceful shutdown hooks for SIGTERM/SIGINT
  app.enableShutdownHooks();

  // LL-S07: Propagate X-Request-Id on every request & response
  app.use((req: Request & { requestId?: string }, res: Response, next: NextFunction) => {
    const id = (req.headers['x-request-id'] as string) || crypto.randomUUID();
    req.requestId = id;
    res.setHeader('X-Request-Id', id);
    next();
  });

  const trustProxy = process.env.TRUST_PROXY;
  if (trustProxy) {
    const httpAdapter = app.getHttpAdapter().getInstance();
    httpAdapter.set('trust proxy', trustProxy === 'true' ? 1 : Number(trustProxy) || trustProxy);
  }

  app.setGlobalPrefix('api/v1');
  app.use(cookieParser());
  const corsOrigins = config.get<string[]>('corsOrigins') || ['http://localhost:3000'];
  app.use(createCsrfOriginMiddleware(corsOrigins));
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.enableCors({
    origin: corsOrigins,
    credentials: true,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );
  app.useGlobalFilters(new ApiExceptionFilter());

  // LL-S09: Gate Swagger in production behind ENABLE_SWAGGER=true
  const nodeEnv = config.get<string>('nodeEnv') || 'development';
  const enableSwagger = process.env.ENABLE_SWAGGER === 'true' || nodeEnv !== 'production';
  if (enableSwagger) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Ledgerlight Document Intelligence API')
      .setDescription('AI-Powered Invoice Ingestion, Multi-LLM Extraction, Decimal Validation, and Hybrid Search API')
      .setVersion('1.0.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document);
  }

  const port = config.get<number>('port') || 4000;
  await app.listen(port);
  logger.log(`Ledgerlight API listening on port ${port}`, 'Bootstrap');
}

bootstrap();
