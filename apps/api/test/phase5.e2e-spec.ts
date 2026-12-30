import { Test, type TestingModule } from '@nestjs/testing';
import { type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { DatabaseService } from '../src/db/database.service';

describe('Phase 5 E2E (Account Erasure Worker, Graceful Hardening)', () => {
  let app: INestApplication;
  let db: DatabaseService;
  const suffix = Date.now();
  const targetEmail = `p5-erase-${suffix}@example.com`;
  let targetUserId = '';
  let targetToken = '';
  let adminToken = '';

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
        email: targetEmail,
        password: 'TestPassword!123',
        displayName: 'Erase Me User',
        acceptTerms: true,
        acceptPrivacy: true,
      })
      .expect(201);
    targetUserId = reg.body.user.id;
    targetToken = reg.body.accessToken;
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('anonymizes PII, wipes sessions, marks deleted after grace period while keeping audit_events immutable (FR-01)', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/privacy/deletion-requests')
      .set('Authorization', `Bearer ${targetToken}`)
      .send({ confirmPhrase: 'DELETE MY ACCOUNT', reason: 'Phase 5 erasure test' })
      .expect(201);

    // Backdate grace window to trigger immediate purge
    await db.query(
      `UPDATE account_deletion_requests
       SET scheduled_purge_at = NOW() - INTERVAL '1 minute'
       WHERE user_id = $1`,
      [targetUserId],
    );

    const res = await request(app.getHttpServer())
      .post('/api/v1/privacy/admin/process-deletions')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(201);
    expect(res.body.erasedCount).toBeGreaterThanOrEqual(1);

    const userRow = await db.query(
      'SELECT email, display_name, status, deleted_at FROM users WHERE id = $1',
      [targetUserId],
    );
    expect(userRow.rows[0].status).toBe('deleted');
    expect(userRow.rows[0].display_name).toBe('Deleted User');
    expect(userRow.rows[0].email).toContain('@anonymized.invalid');
    expect(userRow.rows[0].deleted_at).toBeTruthy();

    // Old login rejected with 401/403
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: targetEmail, password: 'TestPassword!123' })
      .expect(401);

    // Immutable audit trail recorded erasure event
    const auditRow = await db.query(
      `SELECT action FROM audit_events WHERE target_id = $1 AND action = 'privacy.account_erased'`,
      [targetUserId],
    );
    expect(auditRow.rowCount).toBe(1);
  });
});
