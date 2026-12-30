import { Test, type TestingModule } from '@nestjs/testing';
import { type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { generateTotpCode } from '../src/common/crypto.util';
import { DatabaseService } from '../src/db/database.service';

describe('Phase 1 E2E (Auth, Privacy, Catalog, Admin Duplicate Merge, Analytics)', () => {
  let app: INestApplication;
  let db: DatabaseService;
  const suffix = Date.now();
  const userEmail = `phase1-user-${suffix}@example.com`;
  let accessToken = '';
  let refreshToken = '';
  let adminToken = '';
  let createdPrimaryId = '';
  let createdDuplicateId = '';

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.init();
    db = app.get(DatabaseService);
  });

  afterAll(async () => {
    try {
      if (db) {
        if (createdPrimaryId || createdDuplicateId) {
          await db.query('DELETE FROM place_merges WHERE primary_place_id = $1 OR duplicate_place_id = $2', [
            createdPrimaryId,
            createdDuplicateId,
          ]);
          await db.query('DELETE FROM places WHERE id = ANY($1::uuid[])', [
            [createdPrimaryId, createdDuplicateId].filter(Boolean),
          ]);
        }
        await db.query('DELETE FROM users WHERE email = $1', [userEmail]);
      }
    } finally {
      if (app) {
        await app.close();
      }
    }
  });

  it('GET /health reports database and redis healthy', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(res.body.services.database).toBe(true);
    expect(res.body.services.redis).toBe(true);
  });

  it('allows guest browse and geospatial discovery (FR-01, FR-02)', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/places')
      .query({ lat: 12.9719, lng: 77.6412, radius: 3000, category: 'cafe', sort: 'distance' })
      .expect(200);

    expect(res.body.items.length).toBeGreaterThan(0);
    expect(res.body.items[0].category).toBe('cafe');
    expect(typeof res.body.items[0].distanceMeters).toBe('number');
    expect(res.body.total).toBeGreaterThanOrEqual(res.body.items.length);
  });

  it('rejects precise coordinates in analytics events', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/analytics/events')
      .send({
        eventName: 'discovery_view',
        locality: 'Indiranagar',
        metadata: { lat: 12.9719, lng: 77.6412 },
      })
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/v1/analytics/events')
      .send({
        eventName: 'discovery_view',
        locality: 'Indiranagar',
        metadata: { viewMode: 'list' },
      })
      .expect(201);
  });

  it('registers consumer, supports consent updates, MFA setup/verify, export, deletion request & cancel (FR-01)', async () => {
    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: userEmail,
        password: 'TestPassword!123',
        displayName: 'Phase One Tester',
        preferredLocale: 'en',
        acceptTerms: true,
        acceptPrivacy: true,
        confirmAge18Plus: true,
      })
      .expect(201);

    accessToken = reg.body.accessToken;
    refreshToken = reg.body.refreshToken;
    expect(reg.body.user.role).toBe('consumer');
    expect(reg.body.user.ageVerified18Plus).toBe(true);

    // Consumer cannot access admin endpoints
    await request(app.getHttpServer())
      .get('/api/v1/admin/places/duplicates')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(403);

    // Consent update & history
    await request(app.getHttpServer())
      .post('/api/v1/privacy/consents')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ consentType: 'location_verification', granted: true })
      .expect(201);

    const consents = await request(app.getHttpServer())
      .get('/api/v1/privacy/consents')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    expect(consents.body.current.location_verification.granted).toBe(true);

    // Data export omits password hashes
    const exported = await request(app.getHttpServer())
      .get('/api/v1/privacy/export')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    expect(exported.body.profile.email).toBe(userEmail);
    expect(exported.body.profile.password_hash).toBeUndefined();

    // Setup and enable TOTP MFA
    const setup = await request(app.getHttpServer())
      .post('/api/v1/auth/mfa/setup')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(201);
    const code = generateTotpCode(setup.body.secret);
    await request(app.getHttpServer())
      .post('/api/v1/auth/mfa/enable')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ totpCode: code })
      .expect(201);

    // Login without TOTP must fail with MFA_REQUIRED
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: userEmail, password: 'TestPassword!123' })
      .expect(401);

    // Login with valid TOTP succeeds
    const mfaLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: userEmail,
        password: 'TestPassword!123',
        totpCode: generateTotpCode(setup.body.secret),
      })
      .expect(201);
    accessToken = mfaLogin.body.accessToken;
    refreshToken = mfaLogin.body.refreshToken;

    // Account deletion request revokes refresh token
    await request(app.getHttpServer())
      .post('/api/v1/privacy/deletion-requests')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ confirmPhrase: 'DELETE MY ACCOUNT', reason: 'E2E check' })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken })
      .expect(401);

    // Cancel deletion restores active status
    await request(app.getHttpServer())
      .delete('/api/v1/privacy/deletion-requests/current')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
  });

  it('allows admin to detect and merge duplicate venues with audit log (FR-02, FR-10)', async () => {
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'admin@openreview.local', password: 'AdminPassword!123' })
      .expect(201);
    adminToken = login.body.accessToken;

    const p1 = await request(app.getHttpServer())
      .post('/api/v1/admin/places')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: `Test Merge Bistro ${suffix}`,
        category: 'restaurant',
        locality: 'Indiranagar',
        city: 'Bengaluru',
        address: '100 Test Lane, Indiranagar',
        lat: 12.9715,
        lng: 77.6401,
        priceBand: 2,
        tags: ['primary-tag'],
      })
      .expect(201);
    createdPrimaryId = p1.body.id;

    const p2 = await request(app.getHttpServer())
      .post('/api/v1/admin/places')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: `Test Merge Bistro Indiranagar ${suffix}`,
        category: 'restaurant',
        locality: 'Indiranagar',
        city: 'Bengaluru',
        address: '100 Test Ln, Indiranagar',
        lat: 12.97152,
        lng: 77.64012,
        priceBand: 2,
        tags: ['dup-tag'],
      })
      .expect(201);
    createdDuplicateId = p2.body.id;

    const dups = await request(app.getHttpServer())
      .get('/api/v1/admin/places/duplicates')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(dups.body.length).toBeGreaterThan(0);

    const mergeRes = await request(app.getHttpServer())
      .post('/api/v1/admin/places/merge')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        primaryPlaceId: createdPrimaryId,
        duplicatePlaceId: createdDuplicateId,
        reason: 'E2E duplicate venue verification',
      })
      .expect(201);
    expect(mergeRes.body.primaryPlace.tags).toEqual(
      expect.arrayContaining(['primary-tag', 'dup-tag']),
    );

    // Fetching merged duplicate ID redirects transparently to canonical primary
    const resolved = await request(app.getHttpServer())
      .get(`/api/v1/places/${createdDuplicateId}`)
      .expect(200);
    expect(resolved.body.id).toBe(createdPrimaryId);

    // Audit trail contains merge event
    const audit = await request(app.getHttpServer())
      .get('/api/v1/admin/audit-events')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(audit.body.items.some((e: { action: string }) => e.action === 'place.merged')).toBe(true);
  });
});
