import { Test, type TestingModule } from '@nestjs/testing';
import { type INestApplication } from '@nestjs/common';
import request from 'supertest';
import sharp from 'sharp';
import { AppModule } from '../src/app.module';
import { DatabaseService } from '../src/db/database.service';

describe('Phase 2 E2E (Visits, EXIF/S3 Media, Reviews, Drafts, Moderation & Appeals)', () => {
  let app: INestApplication;
  let db: DatabaseService;
  const suffix = Date.now();
  const user1Email = `p2-u1-${suffix}@example.com`;
  const user2Email = `p2-u2-${suffix}@example.com`;
  let user1Token = '';
  let user2Token = '';
  let adminToken = '';
  let modToken = '';
  let placeId = '';
  let review1Id = '';
  let review2Id = '';
  let verifiedVisitId = '';

  // Isolated coordinate away from seeded Indiranagar venues so ambiguity check passes cleanly.
  const placeLat = 12.9001;
  const placeLng = 77.6001;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.init();
    db = app.get(DatabaseService);

    const adminLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'admin@openreview.local', password: 'AdminPassword!123' })
      .expect(201);
    adminToken = adminLogin.body.accessToken;

    const modLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'moderator@openreview.local', password: 'ModPassword!123' })
      .expect(201);
    modToken = modLogin.body.accessToken;

    const reg1 = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: user1Email,
        password: 'TestPassword!123',
        displayName: 'Phase Two User 1',
        acceptTerms: true,
        acceptPrivacy: true,
        confirmAge18Plus: true,
      })
      .expect(201);
    user1Token = reg1.body.accessToken;

    const reg2 = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: user2Email,
        password: 'TestPassword!123',
        displayName: 'Phase Two User 2',
        acceptTerms: true,
        acceptPrivacy: true,
        confirmAge18Plus: true,
      })
      .expect(201);
    user2Token = reg2.body.accessToken;

    const place = await request(app.getHttpServer())
      .post('/api/v1/admin/places')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: `Phase2 Isolated Cafe ${suffix}`,
        category: 'cafe',
        locality: 'Test Sector',
        city: 'Bengaluru',
        address: '42 Isolated Test Road, Bengaluru',
        lat: placeLat,
        lng: placeLng,
        priceBand: 2,
        verificationRadiusMeters: 100,
      })
      .expect(201);
    placeId = place.body.id;
  });

  afterAll(async () => {
    try {
      if (db) {
        if (placeId) {
          await db.query('DELETE FROM places WHERE id = $1', [placeId]);
        }
        await db.query('DELETE FROM users WHERE email = ANY($1::text[])', [[user1Email, user2Email]]);
      }
    } finally {
      if (app) {
        await app.close();
      }
    }
  });

  it('handles denied permission, missing consent, stale/low-accuracy/outside checks, replay prevention, valid verification, and raw proof purge (FR-03)', async () => {
    // Denied permission returns not_verified without throwing
    const denied = await request(app.getHttpServer())
      .post('/api/v1/visits/check')
      .set('Authorization', `Bearer ${user1Token}`)
      .send({ placeId, permissionStatus: 'denied' })
      .expect(201);
    expect(denied.body.status).toBe('not_verified');
    expect(denied.body.failureReason).toBe('PERMISSION_DENIED');

    // Missing location consent returns CONSENT_REQUIRED
    const noConsent = await request(app.getHttpServer())
      .post('/api/v1/visits/check')
      .set('Authorization', `Bearer ${user1Token}`)
      .send({ placeId, permissionStatus: 'granted' })
      .expect(201);
    expect(noConsent.body.status).toBe('not_verified');
    expect(noConsent.body.failureReason).toBe('CONSENT_REQUIRED');

    // Grant location consent
    await request(app.getHttpServer())
      .post('/api/v1/privacy/consents')
      .set('Authorization', `Bearer ${user1Token}`)
      .send({ consentType: 'location_verification', granted: true })
      .expect(201);

    // Low accuracy check (> 50m)
    const ch1 = await request(app.getHttpServer())
      .post('/api/v1/visits/challenge')
      .set('Authorization', `Bearer ${user1Token}`)
      .send({ placeId })
      .expect(201);

    const lowAcc = await request(app.getHttpServer())
      .post('/api/v1/visits/check')
      .set('Authorization', `Bearer ${user1Token}`)
      .send({
        placeId,
        challengeId: ch1.body.challengeId,
        nonce: ch1.body.nonce,
        permissionStatus: 'granted',
        lat: placeLat,
        lng: placeLng,
        accuracyMeters: 120,
        fixCapturedAt: new Date().toISOString(),
      })
      .expect(201);
    expect(lowAcc.body.status).toBe('not_verified');
    expect(lowAcc.body.failureReason).toBe('LOW_ACCURACY');

    // Replay same challenge -> CHALLENGE_REPLAYED
    const replay = await request(app.getHttpServer())
      .post('/api/v1/visits/check')
      .set('Authorization', `Bearer ${user1Token}`)
      .send({
        placeId,
        challengeId: ch1.body.challengeId,
        nonce: ch1.body.nonce,
        permissionStatus: 'granted',
        lat: placeLat,
        lng: placeLng,
        accuracyMeters: 10,
        fixCapturedAt: new Date().toISOString(),
      })
      .expect(201);
    expect(replay.body.failureReason).toBe('CHALLENGE_REPLAYED');

    // Stale fix (> 60s old)
    const chStale = await request(app.getHttpServer())
      .post('/api/v1/visits/challenge')
      .set('Authorization', `Bearer ${user1Token}`)
      .send({ placeId })
      .expect(201);
    const stale = await request(app.getHttpServer())
      .post('/api/v1/visits/check')
      .set('Authorization', `Bearer ${user1Token}`)
      .send({
        placeId,
        challengeId: chStale.body.challengeId,
        nonce: chStale.body.nonce,
        permissionStatus: 'granted',
        lat: placeLat,
        lng: placeLng,
        accuracyMeters: 10,
        fixCapturedAt: new Date(Date.now() - 180_000).toISOString(),
      })
      .expect(201);
    expect(stale.body.failureReason).toBe('STALE_LOCATION_FIX');

    // Valid on-site check -> verified with encrypted raw proof omitted from response
    const chOk = await request(app.getHttpServer())
      .post('/api/v1/visits/challenge')
      .set('Authorization', `Bearer ${user1Token}`)
      .send({ placeId })
      .expect(201);
    const ok = await request(app.getHttpServer())
      .post('/api/v1/visits/check')
      .set('Authorization', `Bearer ${user1Token}`)
      .send({
        placeId,
        challengeId: chOk.body.challengeId,
        nonce: chOk.body.nonce,
        permissionStatus: 'granted',
        lat: placeLat + 0.0001,
        lng: placeLng + 0.0001,
        accuracyMeters: 12,
        fixCapturedAt: new Date().toISOString(),
      })
      .expect(201);
    expect(ok.body.status).toBe('verified');
    expect(ok.body.raw_proof_enc).toBeUndefined();
    expect(ok.body.expiresAt).toBeTruthy();
    verifiedVisitId = ok.body.id;

    // Backdate raw proof expiry and confirm retention purge zeroes raw_proof_enc
    await db.query(
      `UPDATE visits SET raw_proof_expires_at = NOW() - INTERVAL '1 hour' WHERE id = $1`,
      [verifiedVisitId],
    );
    const purge = await request(app.getHttpServer())
      .post('/api/v1/admin/moderation/purge-expired-proofs')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(201);
    expect(purge.body.purgedCount).toBeGreaterThanOrEqual(1);

    const purgedCheck = await db.query(
      'SELECT raw_proof_enc, raw_proof_purged_at FROM visits WHERE id = $1',
      [verifiedVisitId],
    );
    expect(purgedCheck.rows[0].raw_proof_enc).toBeNull();
    expect(purgedCheck.rows[0].raw_proof_purged_at).toBeTruthy();
  });

  it('uploads photo to private SeaweedFS S3, strips EXIF metadata, and flags duplicates', async () => {
    // Generate unique JPEG with synthetic EXIF metadata (unique color per run avoids colliding with prior test hashes)
    const imgWithExif = await sharp({
      create: {
        width: 120,
        height: 120,
        channels: 3,
        background: {
          r: (suffix % 200) + 20,
          g: ((suffix >> 4) % 200) + 20,
          b: ((suffix >> 8) % 200) + 20,
        },
      },
    })
      .jpeg({ quality: 90 })
      .withMetadata({ exif: { IFD0: { Copyright: 'SECRET_EXIF_MARKER_12345' } } })
      .toBuffer();

    const preCheck = await sharp(imgWithExif).metadata();
    expect(preCheck.exif).toBeDefined();

    const upload1 = await request(app.getHttpServer())
      .post('/api/v1/media/upload')
      .set('Authorization', `Bearer ${user1Token}`)
      .field('placeId', placeId)
      .field('consentNoPeopleOrPii', 'true')
      .attach('file', imgWithExif, 'test-dish.jpg')
      .expect(201);

    expect(upload1.body.exifStripped).toBe(true);
    expect(upload1.body.moderationStatus).toBe('approved');
    expect(upload1.body.url).toContain('X-Amz-Signature');

    // Fetch stored bytes via signed URL and verify EXIF was stripped!
    const storedRes = await fetch(upload1.body.url);
    expect(storedRes.ok).toBe(true);
    const storedBuf = Buffer.from(await storedRes.arrayBuffer());
    const postCheck = await sharp(storedBuf).metadata();
    expect(postCheck.exif).toBeUndefined();

    // Same photo uploaded by another user triggers duplicate_warning -> pending_review
    const upload2 = await request(app.getHttpServer())
      .post('/api/v1/media/upload')
      .set('Authorization', `Bearer ${user2Token}`)
      .field('placeId', placeId)
      .field('consentNoPeopleOrPii', 'true')
      .attach('file', imgWithExif, 'copied-dish.jpg')
      .expect(201);
    expect(upload2.body.duplicateWarning).toBe(true);
    expect(upload2.body.moderationStatus).toBe('pending_review');
  });

  it('supports drafts, 1-star verified review parity, single active review, edit history, duplicate text queue, reports & appeals (FR-04, FR-05, FR-08)', async () => {
    // Save and fetch resumable draft
    await request(app.getHttpServer())
      .put(`/api/v1/reviews/drafts/${placeId}`)
      .set('Authorization', `Bearer ${user1Token}`)
      .send({ stars: 1, text: 'Draft note before finishing.' })
      .expect(200);

    const drafts = await request(app.getHttpServer())
      .get('/api/v1/reviews/drafts')
      .set('Authorization', `Bearer ${user1Token}`)
      .expect(200);
    expect(drafts.body.some((d: { placeId: string }) => d.placeId === placeId)).toBe(true);

    // Publish honest 1-STAR verified review -> still eligible_pending_rewards (star parity!)
    const revText = `Cold espresso and slow service on my visit ${suffix}. Honest feedback.`;
    const rev1 = await request(app.getHttpServer())
      .post('/api/v1/reviews')
      .set('Authorization', `Bearer ${user1Token}`)
      .send({
        placeId,
        visitId: verifiedVisitId,
        stars: 1,
        text: revText,
        disclosureType: 'none',
      })
      .expect(201);
    review1Id = rev1.body.id;
    expect(rev1.body.verificationLabel).toBe('verified_recent');
    expect(rev1.body.incentiveStatus).toBe('pending_check');
    expect(rev1.body.status).toBe('published');

    // Duplicate active review blocked (409)
    await request(app.getHttpServer())
      .post('/api/v1/reviews')
      .set('Authorization', `Bearer ${user1Token}`)
      .send({ placeId, stars: 2, text: 'Attempting a second review for same place.' })
      .expect(409);

    // Edit preserves revision history
    await request(app.getHttpServer())
      .patch(`/api/v1/reviews/${review1Id}`)
      .set('Authorization', `Bearer ${user1Token}`)
      .send({ stars: 2, text: `Updated: second cup was warmer, still slow service ${suffix}.` })
      .expect(200);

    const history = await request(app.getHttpServer())
      .get(`/api/v1/reviews/${review1Id}/history`)
      .expect(200);
    expect(history.body.revisions).toHaveLength(1);
    expect(history.body.revisions[0].stars).toBe(1);

    // Second user submits identical text -> flagged duplicate_text & routed to pending_review
    await request(app.getHttpServer())
      .post('/api/v1/reviews')
      .set('Authorization', `Bearer ${user2Token}`)
      .send({ placeId, stars: 2, text: `Updated: second cup was warmer, still slow service ${suffix}.` })
      .expect(201)
      .then((res) => {
        review2Id = res.body.id;
        expect(res.body.status).toBe('pending_review');
        expect(res.body.riskFlags).toContain('duplicate_text');
        expect(res.body.verificationLabel).toBe('unverified');
      });

    // Urgent report on review1
    const report = await request(app.getHttpServer())
      .post('/api/v1/reports')
      .set('Authorization', `Bearer ${user2Token}`)
      .send({
        targetType: 'review',
        targetId: review1Id,
        reasonCode: 'doxxing',
        details: 'Testing urgent triage SLA priority.',
      })
      .expect(201);
    expect(report.body.priority).toBe('urgent');

    // Moderator hides review1 and verifies queue includes pending review2
    const queue = await request(app.getHttpServer())
      .get('/api/v1/admin/moderation/queue')
      .set('Authorization', `Bearer ${modToken}`)
      .expect(200);
    expect(queue.body.counts.reports).toBeGreaterThanOrEqual(1);
    expect(queue.body.pendingReviews.some((r: { id: string }) => r.id === review2Id)).toBe(true);

    await request(app.getHttpServer())
      .post(`/api/v1/admin/moderation/${review1Id}/decision`)
      .set('Authorization', `Bearer ${modToken}`)
      .send({ targetType: 'review', decision: 'hide', reason: 'Temporarily hidden during check.' })
      .expect(201);

    // Hidden review no longer appears publicly
    const pubAfterHide = await request(app.getHttpServer())
      .get(`/api/v1/places/${placeId}/reviews`)
      .expect(200);
    expect(pubAfterHide.body.items.some((r: { id: string }) => r.id === review1Id)).toBe(false);

    // Contributor appeals -> moderator overturns -> review1 restored publicly!
    const appeal = await request(app.getHttpServer())
      .post('/api/v1/appeals')
      .set('Authorization', `Bearer ${user1Token}`)
      .send({
        targetType: 'review',
        targetId: review1Id,
        explanation: 'There is no personal information in my honest review.',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/admin/moderation/${appeal.body.id}/decision`)
      .set('Authorization', `Bearer ${modToken}`)
      .send({ targetType: 'appeal', decision: 'overturn', reason: 'No policy violation found.' })
      .expect(201);

    const pubAfterRestore = await request(app.getHttpServer())
      .get(`/api/v1/places/${placeId}/reviews`)
      .expect(200);
    expect(pubAfterRestore.body.items.some((r: { id: string }) => r.id === review1Id)).toBe(true);
  });
});
