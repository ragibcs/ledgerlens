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
  jwtSecret: string;
  jwtExpiresIn: string;
  corsOrigins: string[];
  uploadDir: string;
  maxFileSizeBytes: number;
  validationTolerance: string;
  lowConfidenceThreshold: number;
  queueConcurrency: number;
  largePdfPageThreshold: number;
  seedAdminEmail: string;
  seedAdminPassword: string;
}

export default (): AppConfig => ({
  port: parseInt(process.env.BACKEND_PORT || '4000', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  databaseUrl:
    process.env.DATABASE_URL ||
    'postgresql://ledgerlight:change_me_in_production@localhost:5432/ledgerlight',
  redisHost: process.env.REDIS_HOST || 'localhost',
  redisPort: parseInt(process.env.REDIS_PORT || '6379', 10),
  redisPassword: process.env.REDIS_PASSWORD || undefined,
  qdrantUrl: process.env.QDRANT_URL || 'http://localhost:6333',
  qdrantCollection: process.env.QDRANT_COLLECTION || 'ledgerlight_chunks',
  processingServiceUrl: process.env.PROCESSING_SERVICE_URL || 'http://localhost:8000',
  jwtSecret: process.env.JWT_SECRET || 'dev-only-change-in-production-32chars-minimum',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '12h',
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:3000,http://127.0.0.1:3000')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  uploadDir: process.env.UPLOAD_DIR || './storage/uploads',
  maxFileSizeBytes: parseInt(process.env.MAX_FILE_SIZE_MB || '50', 10) * 1024 * 1024,
  validationTolerance: process.env.VALIDATION_TOLERANCE || '0.01',
  lowConfidenceThreshold: parseFloat(process.env.LOW_CONFIDENCE_THRESHOLD || '0.75'),
  queueConcurrency: parseInt(process.env.QUEUE_CONCURRENCY || '4', 10),
  largePdfPageThreshold: parseInt(process.env.LARGE_PDF_PAGE_THRESHOLD || '20', 10),
  seedAdminEmail: process.env.SEED_ADMIN_EMAIL || 'admin@ledgerlight.local',
  seedAdminPassword: process.env.SEED_ADMIN_PASSWORD || 'ChangeMe123!',
});
