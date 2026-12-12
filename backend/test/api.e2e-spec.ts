import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { ApiExceptionFilter } from '../src/common/filters/api-exception.filter';
import { DatabaseService } from '../src/database/database.service';

describe('Ledgerlight API (integration)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    process.env.SKIP_DB_INIT = 'true';
    process.env.DISABLE_WORKERS = 'true';

    const mockDb = {
      query: jest.fn().mockResolvedValue({ rows: [], rowCount: 0 }),
      withTransaction: jest.fn(),
    };

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(DatabaseService)
      .useValue(mockDb)
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }),
    );
    app.useGlobalFilters(new ApiExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/v1/health/live responds with liveness status without leaking llmProviders', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health/live').expect(200);
    expect(res.body).toHaveProperty('status', 'ok');
    expect(res.body).not.toHaveProperty('llmProviders');
  });

  it('GET /api/v1/metrics rejects anonymous callers with 401', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/metrics').expect(401);
    expect(res.body).toHaveProperty('error.code', 'METRICS_UNAUTHORIZED');
  });

  it('POST /api/v1/auth/login rejects invalid credentials with 401 while optional mode stays open', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'a@b.co', password: 'wrong-password' })
      .expect(401);
  });

  it('GET /api/v1/documents is served without any credentials', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/documents');
    expect(res.status).not.toBe(401);
    expect(res.status).not.toBe(403);
  });

  it('GET /api/v1/documents/:id rejects malformed ids with a consistent error envelope', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/documents/not-a-uuid').expect(400);
    expect(res.body).toHaveProperty('error.code');
    expect(res.body).toHaveProperty('error.message');
  });

  it('POST /api/v1/jobs/reprocess-failed is reachable without credentials', async () => {
    const res = await request(app.getHttpServer()).post('/api/v1/jobs/reprocess-failed');
    expect(res.status).not.toBe(401);
    expect(res.status).not.toBe(403);
  });
});
