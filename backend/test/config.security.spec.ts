import configuration from '../src/config/configuration';

describe('Configuration', () => {
  const origEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...origEnv };
  });

  it('boots in production without any auth secrets (the app has no sign-in)', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.JWT_SECRET;
    delete process.env.SEED_ADMIN_PASSWORD;
    const cfg = configuration();
    expect(cfg.nodeEnv).toBe('production');
    expect(cfg).not.toHaveProperty('jwtSecret');
    expect(cfg).not.toHaveProperty('seedAdminPassword');
  });

  it('parses CORS origins and upload limits', () => {
    process.env.CORS_ORIGINS = 'https://a.example, https://b.example';
    process.env.MAX_FILE_SIZE_MB = '10';
    const cfg = configuration();
    expect(cfg.corsOrigins).toEqual(['https://a.example', 'https://b.example']);
    expect(cfg.maxFileSizeBytes).toBe(10 * 1024 * 1024);
  });
});
