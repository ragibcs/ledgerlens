import configuration from '../src/config/configuration';

describe('LL-B03 Production configuration security guards', () => {
  const origEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...origEnv };
  });

  it('refuses to boot in production when SEED_ADMIN_PASSWORD is the default ChangeMe123!', () => {
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'a-very-long-random-production-secret-key-at-least-32-chars';
    process.env.SEED_ADMIN_PASSWORD = 'ChangeMe123!';
    expect(() => configuration()).toThrow(/SEED_ADMIN_PASSWORD/i);
  });

  it('refuses to boot in production when SEED_ADMIN_PASSWORD is unset', () => {
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'a-very-long-random-production-secret-key-at-least-32-chars';
    delete process.env.SEED_ADMIN_PASSWORD;
    expect(() => configuration()).toThrow(/SEED_ADMIN_PASSWORD/i);
  });

  it('boots cleanly in production when both JWT_SECRET and SEED_ADMIN_PASSWORD are strong', () => {
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'a-very-long-random-production-secret-key-at-least-32-chars';
    process.env.SEED_ADMIN_PASSWORD = 'Str0ng!Prod#Password2026';
    const cfg = configuration();
    expect(cfg.seedAdminPassword).toBe('Str0ng!Prod#Password2026');
  });
});
