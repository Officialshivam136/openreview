import * as dotenv from 'dotenv';
import * as path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

export interface AppConfig {
  nodeEnv: string;
  port: number;
  host: string;
  corsOrigin: string;
  databaseUrl: string;
  redisUrl: string;
  jwtAccessSecret: string;
  jwtRefreshSecret: string;
  jwtAccessTtlSeconds: number;
  jwtRefreshTtlSeconds: number;
  rawProofEncryptionKey: Buffer;
  mfaIssuer: string;
  s3: {
    endpoint: string | null;
    region: string;
    bucket: string;
    accessKey: string;
    secretKey: string;
    forcePathStyle: boolean;
    signedUrlTtlSeconds: number;
  };
  pilot: {
    defaultCity: string;
    defaultLocality: string;
    verificationRadiusM: number;
    verificationMaxAccuracyM: number;
    verificationMaxFixAgeS: number;
    recentPostWindowMin: number;
    recentVisitValidDays: number;
    rawProofRetentionHours: number;
    minRewardAge: number;
  };
}

function requireEnv(name: string, fallback?: string): string {
  const isProd = process.env.NODE_ENV === 'production';
  const value = process.env[name] ?? (isProd ? undefined : fallback);
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  if (isProd && fallback && value === fallback) {
    throw new Error(`Insecure default value detected for ${name} in production.`);
  }
  return value;
}

function loadEncryptionKey(): Buffer {
  const b64 = requireEnv(
    'RAW_PROOF_ENCRYPTION_KEY_BASE64',
    'ZGV2LW9ubHktMzItYnl0ZS1rZXktY2hhbmdlLW1lISE=',
  );
  const buf = Buffer.from(b64, 'base64');
  if (buf.length !== 32) {
    throw new Error('RAW_PROOF_ENCRYPTION_KEY_BASE64 must decode to exactly 32 bytes (AES-256).');
  }
  return buf;
}

export function loadConfig(): AppConfig {
  const jwtAccessSecret = requireEnv(
    'JWT_ACCESS_SECRET',
    'dev-only-access-secret-change-me-minimum-32-chars',
  );
  const jwtRefreshSecret = requireEnv(
    'JWT_REFRESH_SECRET',
    'dev-only-refresh-secret-change-me-minimum-32-chars',
  );
  if (process.env.NODE_ENV === 'production') {
    if (jwtAccessSecret.length < 32 || jwtRefreshSecret.length < 32) {
      throw new Error('JWT secrets must be at least 32 characters in production.');
    }
    if ((process.env.API_CORS_ORIGIN ?? '').includes('*')) {
      throw new Error('Wildcard API_CORS_ORIGIN is not permitted in production.');
    }
  }

  return {
    nodeEnv: process.env.NODE_ENV ?? 'development',
    port: Number(process.env.API_PORT ?? 4000),
    host: process.env.API_HOST ?? '0.0.0.0',
    corsOrigin: process.env.API_CORS_ORIGIN ?? 'http://localhost:3001',
    databaseUrl: requireEnv(
      'DATABASE_URL',
      'postgresql://openreview:openreview_dev_pass@localhost:5432/openreview',
    ),
    redisUrl: requireEnv('REDIS_URL', 'redis://localhost:6379'),
    jwtAccessSecret,
    jwtRefreshSecret,
    jwtAccessTtlSeconds: Number(process.env.JWT_ACCESS_TTL_SECONDS ?? 900),
    jwtRefreshTtlSeconds: Number(process.env.JWT_REFRESH_TTL_SECONDS ?? 604800),
    rawProofEncryptionKey: loadEncryptionKey(),
    mfaIssuer: process.env.MFA_ISSUER ?? 'OpenReview',
    s3: {
      endpoint: process.env.S3_ENDPOINT || null,
      region: process.env.S3_REGION ?? 'ap-south-1',
      bucket: process.env.S3_BUCKET ?? 'openreview-media-private',
      accessKey: process.env.S3_ACCESS_KEY ?? 'openreview_minio',
      secretKey: process.env.S3_SECRET_KEY ?? 'openreview_minio_secret',
      forcePathStyle: (process.env.S3_FORCE_PATH_STYLE ?? 'true') === 'true',
      signedUrlTtlSeconds: Number(process.env.S3_SIGNED_URL_TTL_SECONDS ?? 300),
    },
    pilot: {
      defaultCity: process.env.PILOT_DEFAULT_CITY ?? 'Bengaluru',
      defaultLocality: process.env.PILOT_DEFAULT_LOCALITY ?? 'Indiranagar',
      verificationRadiusM: Number(process.env.PILOT_VERIFICATION_RADIUS_M ?? 100),
      verificationMaxAccuracyM: Number(process.env.PILOT_VERIFICATION_MAX_ACCURACY_M ?? 50),
      verificationMaxFixAgeS: Number(process.env.PILOT_VERIFICATION_MAX_FIX_AGE_S ?? 60),
      recentPostWindowMin: Number(process.env.PILOT_RECENT_POST_WINDOW_MIN ?? 120),
      recentVisitValidDays: Number(process.env.PILOT_RECENT_VISIT_VALID_DAYS ?? 7),
      rawProofRetentionHours: Number(process.env.PILOT_RAW_PROOF_RETENTION_HOURS ?? 24),
      minRewardAge: Number(process.env.PILOT_MIN_REWARD_AGE ?? 18),
    },
  };
}

export const APP_CONFIG = Symbol('APP_CONFIG');
