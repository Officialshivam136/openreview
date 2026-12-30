import { loadConfig } from './env';

describe('production env fail-fast checks', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('rejects insecure default secrets in production', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.JWT_ACCESS_SECRET;
    expect(() => loadConfig()).toThrow(/Missing required environment variable/);

    process.env.DATABASE_URL = 'postgresql://u:p@db/openreview';
    process.env.REDIS_URL = 'redis://redis:6379';
    process.env.JWT_ACCESS_SECRET = 'dev-only-access-secret-change-me-minimum-32-chars';
    process.env.JWT_REFRESH_SECRET = 'a'.repeat(40);
    process.env.RAW_PROOF_ENCRYPTION_KEY_BASE64 = Buffer.alloc(32, 5).toString('base64');
    process.env.API_CORS_ORIGIN = 'https://app.openreview.in';
    expect(() => loadConfig()).toThrow(/Insecure default value/);
  });

  it('rejects wildcard CORS in production', () => {
    process.env.NODE_ENV = 'production';
    process.env.DATABASE_URL = 'postgresql://u:p@db/openreview';
    process.env.REDIS_URL = 'redis://redis:6379';
    process.env.JWT_ACCESS_SECRET = 'x'.repeat(40);
    process.env.JWT_REFRESH_SECRET = 'y'.repeat(40);
    process.env.RAW_PROOF_ENCRYPTION_KEY_BASE64 = Buffer.alloc(32, 5).toString('base64');
    process.env.API_CORS_ORIGIN = '*';
    expect(() => loadConfig()).toThrow(/Wildcard API_CORS_ORIGIN/);
  });

  it('accepts strong production secrets with explicit origin', () => {
    process.env.NODE_ENV = 'production';
    process.env.DATABASE_URL = 'postgresql://u:p@db/openreview';
    process.env.REDIS_URL = 'redis://redis:6379';
    process.env.JWT_ACCESS_SECRET = 'x'.repeat(40);
    process.env.JWT_REFRESH_SECRET = 'y'.repeat(40);
    process.env.RAW_PROOF_ENCRYPTION_KEY_BASE64 = Buffer.alloc(32, 5).toString('base64');
    process.env.API_CORS_ORIGIN = 'https://app.openreview.in';
    const cfg = loadConfig();
    expect(cfg.nodeEnv).toBe('production');
  });
});
