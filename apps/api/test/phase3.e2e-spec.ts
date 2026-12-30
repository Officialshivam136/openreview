import { Test, type TestingModule } from '@nestjs/testing';
import { type INestApplication } from '@nestjs/common';
import request from 'supertest';
import sharp from 'sharp';
import { AppModule } from '../src/app.module';
import { DatabaseService } from '../src/db/database.service';

describe('Phase 3 E2E (P0 Release Gates: Ledger Parity, Caps, Atomic Redemptions, Refunds, Merchant, Reconciliation)', () => {
  let app: INestApplication;
  let db: DatabaseService;
  const suffix = Date.now();
  const consumerEmail = `p3-user-${suffix}@example.com`;
  const ownerEmail = `p3-owner-${suffix}@example.com`;
  let adminToken = '';
  let consumerToken = '';
  let consumerId = '';
  let ownerToken = '';
  let placeAId = '';
  let placeBId = '';
  let placeCId = '';
  let offerId = '';
  let reviewAId = '';
  let redeemedCode = '';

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

    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: consumerEmail,
        password: 'TestPassword!123',
        displayName: 'Phase3 Reviewer',
        acceptTerms: true,
        acceptPrivacy: true,
        confirmAge18Plus: true,
      })
      .expect(201);
    consumerToken = reg.body.accessToken;
    consumerId = reg.body.user.id;

    await request(app.getHttpServer())
      .post('/api/v1/privacy/consents')
      .set('Authorization', `Bearer ${consumerToken}`)
      .send({ consentType: 'location_verification', granted: true })
      .expect(201);

    const ownerReg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: ownerEmail,
        password: 'TestPassword!123',
        displayName: 'Phase3 Owner',
        acceptTerms: true,
        acceptPrivacy: true,
        confirmAge18Plus: true,
      })
      .expect(201);
    ownerToken = ownerReg.body.accessToken;

    await request(app.getHttpServer())
      .post('/api/v1/privacy/consents')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ consentType: 'location_verification', granted: true })
      .expect(201);

    // 3 isolated test venues > 2km apart (no ambiguity!)
    const mkPlace = async (name: string, lat: number, lng: number) => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/admin/places')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name,
          category: 'cafe',
          locality: 'Phase3 Zone',
          city: 'Bengaluru',
          address: `10 Test Rd ${name}`,
          lat,
          lng,
          priceBand: 2,
          verificationRadiusMeters: 100,
        })
        .expect(201);
      return res.body.id as string;
    };

    placeAId = await mkPlace(`P3 Venue A ${suffix}`, 12.81, 77.51);
    placeBId = await mkPlace(`P3 Venue B ${suffix}`, 12.812, 77.512);
    placeCId = await mkPlace(`P3 Venue C ${suffix}`, 12.814, 77.514);
  });

  afterAll(async () => {
    try {
      if (db) {
        // Restore singleton program_controls cleanly after cap/pause tests.
        await db.query(`
          UPDATE program_controls
          SET rewards_paused = FALSE,
              redemptions_paused = FALSE,
              daily_cap_points = 50,
              monthly_cap_points = 300,
              global_budget_max_points = 100000
          WHERE id = 1
        `);
      }
    } finally {
      if (app) {
        await app.close();
      }
    }
  });

  async function verifyAt(token: string, placeId: string, lat: number, lng: number): Promise<string> {
    const ch = await request(app.getHttpServer())
      .post('/api/v1/visits/challenge')
      .set('Authorization', `Bearer ${token}`)
      .send({ placeId })
      .expect(201);
    const v = await request(app.getHttpServer())
      .post('/api/v1/visits/check')
      .set('Authorization', `Bearer ${token}`)
      .send({
        placeId,
        challengeId: ch.body.challengeId,
        nonce: ch.body.nonce,
        permissionStatus: 'granted',
        lat,
        lng,
        accuracyMeters: 10,
        fixCapturedAt: new Date().toISOString(),
      })
      .expect(201);
    expect(v.body.status).toBe('verified');
    return v.body.id as string;
  }

  it('grants equal 20+5 pts for 1-star review with photo, enforces daily cap & immutability trigger (FR-06)', async () => {
    const img = await sharp({
      create: {
        width: 80,
        height: 80,
        channels: 3,
        background: {
          r: ((suffix + 37) % 200) + 20,
          g: ((suffix >> 3) % 200) + 20,
          b: ((suffix >> 7) % 200) + 20,
        },
      },
    })
      .jpeg()
      .toBuffer();

    const photo = await request(app.getHttpServer())
      .post('/api/v1/media/upload')
      .set('Authorization', `Bearer ${consumerToken}`)
      .field('placeId', placeAId)
      .field('consentNoPeopleOrPii', 'true')
      .attach('file', img, 'coffee.jpg')
      .expect(201);

    const visitA = await verifyAt(consumerToken, placeAId, 12.81, 77.51);
    const revA = await request(app.getHttpServer())
      .post('/api/v1/reviews')
      .set('Authorization', `Bearer ${consumerToken}`)
      .send({
        placeId: placeAId,
        visitId: visitA,
        stars: 1,
        text: `Honest 1-star feedback for venue A test ${suffix}. Needs work.`,
        mediaIds: [photo.body.id],
      })
      .expect(201);
    reviewAId = revA.body.id;

    // 5-star review at place B earns exact same base 20 pts
    const visitB = await verifyAt(consumerToken, placeBId, 12.812, 77.512);
    await request(app.getHttpServer())
      .post('/api/v1/reviews')
      .set('Authorization', `Bearer ${consumerToken}`)
      .send({
        placeId: placeBId,
        visitId: visitB,
        stars: 5,
        text: `Great experience at venue B test ${suffix}. Loved the pour-over.`,
      })
      .expect(201);

    // 25 + 20 = 45 pending points; place C (would reach 65 > 50 daily cap!) must get capped -> 0 pts
    const visitC = await verifyAt(consumerToken, placeCId, 12.814, 77.514);
    const revC = await request(app.getHttpServer())
      .post('/api/v1/reviews')
      .set('Authorization', `Bearer ${consumerToken}`)
      .send({
        placeId: placeCId,
        visitId: visitC,
        stars: 4,
        text: `Solid spot at venue C test ${suffix}. Testing daily cap enforcement.`,
      })
      .expect(201);
    expect(revC.body.incentiveStatus).toBe('ineligible_cap');

    const wallet = await request(app.getHttpServer())
      .get('/api/v1/wallet')
      .set('Authorization', `Bearer ${consumerToken}`)
      .expect(200);
    expect(wallet.body.pendingBalance).toBe(45);
    expect(wallet.body.availableBalance).toBe(0);

    // Editing revA must NOT grant extra points
    await request(app.getHttpServer())
      .patch(`/api/v1/reviews/${reviewAId}`)
      .set('Authorization', `Bearer ${consumerToken}`)
      .send({ stars: 2, text: `Edited honest feedback for venue A test ${suffix}. Still fair.` })
      .expect(200);
    const walletAfterEdit = await request(app.getHttpServer())
      .get('/api/v1/wallet')
      .set('Authorization', `Bearer ${consumerToken}`)
      .expect(200);
    expect(walletAfterEdit.body.pendingBalance).toBe(45);

    // Immutable ledger trigger blocks UPDATE / DELETE at DB layer
    await expect(
      db.query(`UPDATE points_ledger SET amount = 999 WHERE user_id = $1`, [consumerId]),
    ).rejects.toThrow(/append-only/);
  });

  it('settles pending -> available idempotently via settlement worker (FR-06)', async () => {
    const first = await request(app.getHttpServer())
      .post('/api/v1/admin/rewards/settle?ignoreDelay=true')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(201);
    expect(first.body.settledPoints).toBeGreaterThanOrEqual(45);

    // Calling settle again must NOT double-credit
    await request(app.getHttpServer())
      .post('/api/v1/admin/rewards/settle?ignoreDelay=true')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(201);

    const wallet = await request(app.getHttpServer())
      .get('/api/v1/wallet')
      .set('Authorization', `Bearer ${consumerToken}`)
      .expect(200);
    expect(wallet.body.pendingBalance).toBe(0);
    expect(wallet.body.availableBalance).toBe(45);
  });

  it('enforces merchant claim, blocks star-targeted offers, handles public reply, owner self-review exclusion, voucher validation, concurrent race & failure refund (FR-07, FR-09)', async () => {
    // Submit & approve venue claim for Place A
    const claim = await request(app.getHttpServer())
      .post(`/api/v1/places/${placeAId}/claim`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        businessName: `P3 Cafe Owner ${suffix}`,
        evidenceNote: 'GST & FSSAI certificate verified during test.',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/admin/claims/${claim.body.id}/decision`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'approve', reason: 'Verified ownership documents.' })
      .expect(201);

    // Re-login owner so JWT reflects upgraded role='merchant'
    const ownerLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: ownerEmail, password: 'TestPassword!123' })
      .expect(201);
    ownerToken = ownerLogin.body.accessToken;

    // Owner self-reviewing own venue earns 0 points (ineligible_conflicted)
    const ownerVisit = await verifyAt(ownerToken, placeAId, 12.81, 77.51);
    const ownerRev = await request(app.getHttpServer())
      .post('/api/v1/reviews')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        placeId: placeAId,
        visitId: ownerVisit,
        stars: 5,
        text: `Owner trying to review own cafe ${suffix} for points.`,
      })
      .expect(201);
    expect(ownerRev.body.incentiveStatus).toBe('ineligible_conflicted');

    // Merchant replies publicly to consumer's 2-star review
    await request(app.getHttpServer())
      .post(`/api/v1/merchant/reviews/${reviewAId}/reply`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ body: 'Thank you for the candid feedback — we adjusted our espresso dial-in.' })
      .expect(201);

    // Rejects star-rating targeting fields on offer creation (strict Zod schema)
    await request(app.getHttpServer())
      .post('/api/v1/merchant/offers')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        placeId: placeAId,
        title: 'Bad Offer Only 5 Star',
        description: 'Attempting to reward only high ratings.',
        terms: 'Minimum 5 stars required.',
        costPoints: 25,
        faceValueInr: 10,
        inventoryTotal: 2,
        minStars: 5,
        expiresAt: new Date(Date.now() + 86_400_000 * 30).toISOString(),
      })
      .expect(400);

    // Create valid offer (cost 25 pts, inventory 10)
    const offer = await request(app.getHttpServer())
      .post('/api/v1/merchant/offers')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        placeId: placeAId,
        title: `P3 Espresso Perk ${suffix}`,
        description: 'Valid for all customers regardless of rating.',
        terms: 'One voucher per visit. Non-cash pilot perk.',
        costPoints: 25,
        faceValueInr: 10,
        inventoryTotal: 10,
        expiresAt: new Date(Date.now() + 86_400_000 * 30).toISOString(),
      })
      .expect(201);
    offerId = offer.body.id;

    // 1. Simulated issuance failure refunds once & leaves balance intact (45 pts)
    const failed = await request(app.getHttpServer())
      .post('/api/v1/redemptions')
      .set('Authorization', `Bearer ${consumerToken}`)
      .set('Idempotency-Key', `fail-test-${suffix}`)
      .send({ offerId, simulateIssuanceFailure: true })
      .expect(201);
    expect(failed.body.status).toBe('failed_refunded');

    const walletAfterFail = await request(app.getHttpServer())
      .get('/api/v1/wallet')
      .set('Authorization', `Bearer ${consumerToken}`)
      .expect(200);
    expect(walletAfterFail.body.availableBalance).toBe(45);

    // 2. Concurrent redemption race (2 requests of 25 pts against 45 pts balance!)
    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/redemptions')
        .set('Authorization', `Bearer ${consumerToken}`)
        .set('Idempotency-Key', `race-a-${suffix}`)
        .send({ offerId }),
      request(app.getHttpServer())
        .post('/api/v1/redemptions')
        .set('Authorization', `Bearer ${consumerToken}`)
        .set('Idempotency-Key', `race-b-${suffix}`)
        .send({ offerId }),
    ]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 400]);

    const winner = r1.status === 201 ? r1 : r2;
    redeemedCode = winner.body.voucherCode;
    const winningKey = r1.status === 201 ? `race-a-${suffix}` : `race-b-${suffix}`;

    // 3. Replaying winning idempotency key returns identical voucher without double debit
    const replay = await request(app.getHttpServer())
      .post('/api/v1/redemptions')
      .set('Authorization', `Bearer ${consumerToken}`)
      .set('Idempotency-Key', winningKey)
      .send({ offerId })
      .expect(201);
    expect(replay.body.id).toBe(winner.body.id);

    const walletAfterWin = await request(app.getHttpServer())
      .get('/api/v1/wallet')
      .set('Authorization', `Bearer ${consumerToken}`)
      .expect(200);
    expect(walletAfterWin.body.availableBalance).toBe(20);

    // 4. Merchant validates voucher code once; second attempt rejected (409)
    await request(app.getHttpServer())
      .post('/api/v1/merchant/redemptions/validate-code')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ code: redeemedCode })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/merchant/redemptions/validate-code')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ code: redeemedCode })
      .expect(409);

    // 5. Global reconciliation must be perfectly balanced with 0 discrepancies!
    const rec = await request(app.getHttpServer())
      .get('/api/v1/admin/rewards/reconciliation')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(rec.body.balanced).toBe(true);
    expect(rec.body.discrepancies).toEqual([]);
  });
});
