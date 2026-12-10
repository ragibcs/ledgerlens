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

  it('POST /api/v1/auth/login validates DTO and returns consistent error envelope', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'not-an-email', password: '123' })
      .expect(400);
    expect(res.body).toHaveProperty('error.code');
    expect(res.body).toHaveProperty('error.message');
    expect(res.body).toHaveProperty('error.details');
  });

  it('GET /api/v1/documents rejects unauthenticated requests with 401 envelope', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/documents').expect(401);
    expect(res.body).toHaveProperty('error.code');
    expect(res.body).toHaveProperty('error.message');
  });

  it('POST /api/v1/documents/:id/reject requires authentication', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/documents/00000000-0000-0000-0000-000000000001/reject')
      .send({ reason: 'Tampered scan' })
      .expect(401);
    expect(res.body).toHaveProperty('error.code');
  });

  it('POST /api/v1/jobs/reprocess-failed requires authentication', async () => {
    const res = await request(app.getHttpServer()).post('/api/v1/jobs/reprocess-failed').expect(401);
    expect(res.body).toHaveProperty('error.code');
  });
});
