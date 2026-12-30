import { Test, type TestingModule } from '@nestjs/testing';
import { type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { DatabaseService } from '../src/db/database.service';

describe('Phase 4 E2E (P1: Saved Places, Helpful Votes, Recommendations, Partner QR, Redacted Receipt Proof)', () => {
  let app: INestApplication;
  let db: DatabaseService;
  const suffix = Date.now();
  const user1Email = `p4-u1-${suffix}@example.com`;
  const user2Email = `p4-u2-${suffix}@example.com`;
  let adminToken = '';
  let user1Token = '';
  let user2Token = '';
  let placeId = '';
  let review1Id = '';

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

    const r1 = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: user1Email,
        password: 'TestPassword!123',
        displayName: 'Phase4 Explorer',
        acceptTerms: true,
        acceptPrivacy: true,
        confirmAge18Plus: true,
      })
      .expect(201);
    user1Token = r1.body.accessToken;

    const r2 = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: user2Email,
        password: 'TestPassword!123',
        displayName: 'Phase4 Voter',
        acceptTerms: true,
        acceptPrivacy: true,
        confirmAge18Plus: true,
      })
      .expect(201);
    user2Token = r2.body.accessToken;

    const p = await request(app.getHttpServer())
      .post('/api/v1/admin/places')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: `P4 QR Place ${suffix}`,
        category: 'street_food',
        locality: 'Indiranagar',
        city: 'Bengaluru',
        address: '88 Test Cross, Indiranagar',
        lat: 12.8501,
        lng: 77.5501,
        priceBand: 1,
      })
      .expect(201);
    placeId = p.body.id;
  });

  afterAll(async () => {
    try {
      if (db && placeId) {
        await db.query('DELETE FROM places WHERE id = $1', [placeId]);
      }
    } finally {
      if (app) {
        await app.close();
      }
    }
  });

  it('supports saved places, helpful votes (blocking self-votes), and opt-in recommendations (FR-11)', async () => {
    // Save & verify listed
    await request(app.getHttpServer())
      .post(`/api/v1/saved-places/${placeId}`)
      .set('Authorization', `Bearer ${user1Token}`)
      .expect(201);

    const saved = await request(app.getHttpServer())
      .get('/api/v1/saved-places')
      .set('Authorization', `Bearer ${user1Token}`)
      .expect(200);
    expect(saved.body.some((p: { id: string }) => p.id === placeId)).toBe(true);

    // Without personalization consent -> non-personalized fallback
    const recOff = await request(app.getHttpServer())
      .get('/api/v1/recommendations')
      .set('Authorization', `Bearer ${user1Token}`)
      .expect(200);
    expect(recOff.body.personalized).toBe(false);

    // Enable opt-in personalization -> category/locality recommendations
    await request(app.getHttpServer())
      .post('/api/v1/privacy/consents')
      .set('Authorization', `Bearer ${user1Token}`)
      .send({ consentType: 'personalization', granted: true })
      .expect(201);
    const recOn = await request(app.getHttpServer())
      .get('/api/v1/recommendations')
      .set('Authorization', `Bearer ${user1Token}`)
      .expect(200);
    expect(recOn.body.personalized).toBe(true);

    // Publish review & test helpful votes (self-vote blocked!)
    const rev = await request(app.getHttpServer())
      .post('/api/v1/reviews')
      .set('Authorization', `Bearer ${user1Token}`)
      .send({
        placeId,
        stars: 4,
        text: `Great evening chaat spot test ${suffix} with crispy puris.`,
      })
      .expect(201);
    review1Id = rev.body.id;

    await request(app.getHttpServer())
      .post(`/api/v1/reviews/${review1Id}/helpful`)
      .set('Authorization', `Bearer ${user1Token}`)
      .expect(400);

    const vote = await request(app.getHttpServer())
      .post(`/api/v1/reviews/${review1Id}/helpful`)
      .set('Authorization', `Bearer ${user2Token}`)
      .expect(201);
    expect(vote.body.helpfulCount).toBe(1);
    expect(vote.body.viewerVotedHelpful).toBe(true);

    const unvote = await request(app.getHttpServer())
      .delete(`/api/v1/reviews/${review1Id}/helpful`)
      .set('Authorization', `Bearer ${user2Token}`)
      .expect(200);
    expect(unvote.body.helpfulCount).toBe(0);
  });

  it('supports short-lived partner QR visit verification & redacted receipt proof with duplicate protection and admin approval (FR-12)', async () => {
    // Admin/merchant creates short-lived Partner QR token
    const qr = await request(app.getHttpServer())
      .post(`/api/v1/merchant/places/${placeId}/qr-token`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ label: 'Counter QR', ttlMinutes: 60, maxUses: 5 })
      .expect(201);
    expect(qr.body.qrToken).toMatch(/^ORQR-/);

    // User2 verifies visit via QR token
    const vQr = await request(app.getHttpServer())
      .post('/api/v1/visits/qr-verify')
      .set('Authorization', `Bearer ${user2Token}`)
      .send({ placeId, qrToken: qr.body.qrToken })
      .expect(201);
    expect(vQr.body.evidence_type).toBe('partner_qr');
    expect(vQr.body.status).toBe('verified');

    // Same user reusing token blocked (409)
    await request(app.getHttpServer())
      .post('/api/v1/visits/qr-verify')
      .set('Authorization', `Bearer ${user2Token}`)
      .send({ placeId, qrToken: qr.body.qrToken })
      .expect(409);

    // Submit redacted receipt proof for user1
    const receipt = await request(app.getHttpServer())
      .post('/api/v1/visits/receipt-proof')
      .set('Authorization', `Bearer ${user1Token}`)
      .send({
        placeId,
        receiptReference: `INV-${suffix}`,
        receiptDate: new Date().toISOString().slice(0, 10),
        notes: 'Redacted copy — UPI and phone masked.',
        consentRedactedPii: true,
      })
      .expect(201);
    expect(receipt.body.status).toBe('pending_review');

    // Duplicate receipt reference blocked (409)
    await request(app.getHttpServer())
      .post('/api/v1/visits/receipt-proof')
      .set('Authorization', `Bearer ${user2Token}`)
      .send({
        placeId,
        receiptReference: `INV-${suffix}`,
        receiptDate: new Date().toISOString().slice(0, 10),
        consentRedactedPii: true,
      })
      .expect(409);

    // Admin approves receipt proof -> verifies linked visit!
    const approved = await request(app.getHttpServer())
      .post(`/api/v1/admin/proofs/receipts/${receipt.body.id}/decision`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'approve', reason: 'Verified receipt reference.' })
      .expect(201);
    expect(approved.body.status).toBe('approved');
  });
});
