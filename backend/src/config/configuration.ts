export interface AppConfig {
  port: number;
  nodeEnv: string;
  databaseUrl: string;
  redisHost: string;
  redisPort: number;
  redisPassword?: string;
  qdrantUrl: string;
  qdrantCollection: string;
  processingServiceUrl: string;
  internalApiToken?: string;
  jwtSecret: string;
  jwtExpiresIn: string;
  allowPublicRegistration: boolean;
  corsOrigins: string[];
  uploadDir: string;
  maxFileSizeBytes: number;
  validationTolerance: string;
  lowConfidenceThreshold: number;
  queueConcurrency: number;
  llmRateLimitPerMin: number;
  largePdfPageThreshold: number;
  seedAdminEmail: string;
  seedAdminPassword: string;
  metricsToken?: string;
}

const INSECURE_DEFAULTS = new Set([
  '',
  'dev-only-change-in-production-32chars-minimum',
  'replace_with_a_long_random_secret_at_least_32_chars',
]);

const INSECURE_PASSWORDS = new Set(['', 'ChangeMe123!', 'password', 'password123', 'admin123']);

export default (): AppConfig => {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const jwtSecret = process.env.JWT_SECRET || 'dev-only-change-in-production-32chars-minimum';
  const rawSeedPassword = process.env.SEED_ADMIN_PASSWORD;

  if (nodeEnv === 'production' && (INSECURE_DEFAULTS.has(jwtSecret) || jwtSecret.length < 32)) {
    throw new Error(
      'FATAL: JWT_SECRET must be set to a strong random string (>= 32 chars) in production.',
    );
  }

  if (
    nodeEnv === 'production' &&
    (!rawSeedPassword || INSECURE_PASSWORDS.has(rawSeedPassword) || rawSeedPassword.length < 12)
  ) {
    throw new Error(
      'FATAL: SEED_ADMIN_PASSWORD must be explicitly set to a strong password (>= 12 chars, non-default) in production.',
    );
  }

  return {
    port: parseInt(process.env.BACKEND_PORT || '4000', 10),
    nodeEnv,
    databaseUrl:
      process.env.DATABASE_URL ||
      'postgresql://ledgerlight:change_me_in_production@localhost:5432/ledgerlight',
    redisHost: process.env.REDIS_HOST || 'localhost',
    redisPort: parseInt(process.env.REDIS_PORT || '6379', 10),
    redisPassword: process.env.REDIS_PASSWORD || undefined,
    qdrantUrl: process.env.QDRANT_URL || 'http://localhost:6333',
    qdrantCollection: process.env.QDRANT_COLLECTION || 'ledgerlight_chunks',
    processingServiceUrl: process.env.PROCESSING_SERVICE_URL || 'http://localhost:8000',
    internalApiToken: process.env.INTERNAL_API_TOKEN || undefined,
    jwtSecret,
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || '15m',
    allowPublicRegistration:
      process.env.ALLOW_PUBLIC_REGISTRATION !== undefined
        ? process.env.ALLOW_PUBLIC_REGISTRATION === 'true'
        : nodeEnv !== 'production',
    corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:3000,http://127.0.0.1:3000')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    uploadDir: process.env.UPLOAD_DIR || './storage/uploads',
    maxFileSizeBytes: parseInt(process.env.MAX_FILE_SIZE_MB || '200', 10) * 1024 * 1024,
    validationTolerance: process.env.VALIDATION_TOLERANCE || '0.01',
    lowConfidenceThreshold: parseFloat(process.env.LOW_CONFIDENCE_THRESHOLD || '0.75'),
    queueConcurrency: parseInt(process.env.QUEUE_CONCURRENCY || '4', 10),
    llmRateLimitPerMin: parseInt(process.env.LLM_RATE_LIMIT_PER_MIN || '30', 10),
    largePdfPageThreshold: parseInt(process.env.LARGE_PDF_PAGE_THRESHOLD || '20', 10),
    seedAdminEmail: process.env.SEED_ADMIN_EMAIL || 'admin@ledgerlight.local',
    seedAdminPassword: process.env.SEED_ADMIN_PASSWORD || 'ChangeMe123!',
    metricsToken: process.env.METRICS_TOKEN || undefined,
  };
};
