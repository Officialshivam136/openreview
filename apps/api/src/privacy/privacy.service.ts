import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import {
  PILOT_DEFAULTS,
  type ConsentRecord,
  type ConsentUpdateInput,
  type DeletionRequestInput,
  type DeletionRequestSummary,
} from '@openreview/shared';
import { DatabaseService } from '../db/database.service';
import { AuditService } from '../audit/audit.service';

interface ConsentRow {
  id: string;
  consent_type: ConsentRecord['consentType'];
  version: string;
  granted: boolean;
  recorded_at: Date;
}

interface DeletionRow {
  id: string;
  status: DeletionRequestSummary['status'];
  reason: string | null;
  requested_at: Date;
  scheduled_purge_at: Date;
}

@Injectable()
export class PrivacyService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrivacyService.name);
  private erasureTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  onModuleInit() {
    this.erasureTimer = setInterval(() => {
      this.purgeDueDeletedAccounts().catch((err) =>
        this.logger.warn(`Account erasure worker failed: ${(err as Error).message}`),
      );
    }, 6 * 60 * 60 * 1000);
    this.erasureTimer.unref();
  }

  onModuleDestroy() {
    if (this.erasureTimer) {
      clearInterval(this.erasureTimer);
      this.erasureTimer = null;
    }
  }

  async getConsents(userId: string): Promise<{
    current: Record<string, ConsentRecord>;
    history: ConsentRecord[];
    deletionRequest: DeletionRequestSummary | null;
    retentionPolicy: {
      rawLocationProofHours: number;
      accountDeletionGraceDays: number;
      exactCoordinatesPublic: false;
    };
  }> {
    const historyRes = await this.db.query<ConsentRow>(
      `SELECT id, consent_type, version, granted, recorded_at
       FROM consents
       WHERE user_id = $1
       ORDER BY recorded_at DESC
       LIMIT 100`,
      [userId],
    );

    const history: ConsentRecord[] = historyRes.rows.map((r) => ({
      id: r.id,
      consentType: r.consent_type,
      version: r.version,
      granted: r.granted,
      recordedAt: r.recorded_at.toISOString(),
    }));

    const current: Record<string, ConsentRecord> = {};
    for (const item of history) {
      if (!current[item.consentType]) {
        current[item.consentType] = item;
      }
    }

    const delRes = await this.db.query<DeletionRow>(
      `SELECT id, status, reason, requested_at, scheduled_purge_at
       FROM account_deletion_requests
       WHERE user_id = $1 AND status IN ('requested', 'processing')
       ORDER BY requested_at DESC
       LIMIT 1`,
      [userId],
    );

    const deletionRequest = delRes.rows[0]
      ? {
          id: delRes.rows[0].id,
          status: delRes.rows[0].status,
          reason: delRes.rows[0].reason,
          requestedAt: delRes.rows[0].requested_at.toISOString(),
          scheduledPurgeAt: delRes.rows[0].scheduled_purge_at.toISOString(),
        }
      : null;

    return {
      current,
      history,
      deletionRequest,
      retentionPolicy: {
        rawLocationProofHours: PILOT_DEFAULTS.rawProofRetentionHours,
        accountDeletionGraceDays: 7,
        exactCoordinatesPublic: false,
      },
    };
  }

  async updateConsent(userId: string, role: string, input: ConsentUpdateInput): Promise<ConsentRecord> {
    const version = input.version ?? PILOT_DEFAULTS.currentPolicyVersion;
    return this.db.withTransaction(async (client) => {
      const inserted = await client.query<ConsentRow>(
        `INSERT INTO consents (user_id, consent_type, version, granted)
         VALUES ($1, $2, $3, $4)
         RETURNING id, consent_type, version, granted, recorded_at`,
        [userId, input.consentType, version, input.granted],
      );
      if (input.consentType === 'age_18_plus') {
        await client.query(
          'UPDATE users SET age_verified_18_plus = $2, updated_at = NOW() WHERE id = $1',
          [userId, input.granted],
        );
      }
      await this.audit.record(
        {
          actorUserId: userId,
          actorRole: role,
          action: 'privacy.consent_updated',
          targetType: 'user',
          targetId: userId,
          metadata: { consentType: input.consentType, granted: input.granted, version },
        },
        client,
      );
      const r = inserted.rows[0];
      return {
        id: r.id,
        consentType: r.consent_type,
        version: r.version,
        granted: r.granted,
        recordedAt: r.recorded_at.toISOString(),
      };
    });
  }

  async exportUserData(userId: string) {
    const userRes = await this.db.query(
      `SELECT id, email, display_name, role, status, preferred_locale, age_verified_18_plus, mfa_enabled, created_at
       FROM users WHERE id = $1`,
      [userId],
    );
    if (!userRes.rows[0]) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found.' });
    }
    const consentsRes = await this.db.query(
      `SELECT consent_type, version, granted, recorded_at FROM consents WHERE user_id = $1 ORDER BY recorded_at ASC`,
      [userId],
    );
    const deletionsRes = await this.db.query(
      `SELECT id, status, reason, requested_at, scheduled_purge_at, completed_at
       FROM account_deletion_requests WHERE user_id = $1 ORDER BY requested_at ASC`,
      [userId],
    );
    return {
      exportedAt: new Date().toISOString(),
      profile: userRes.rows[0],
      consents: consentsRes.rows,
      deletionRequests: deletionsRes.rows,
      note: 'Raw verification evidence, password hashes, and MFA secrets are excluded from exports for security.',
    };
  }

  async requestDeletion(
    userId: string,
    role: string,
    input: DeletionRequestInput,
  ): Promise<DeletionRequestSummary> {
    const existing = await this.db.query(
      `SELECT id FROM account_deletion_requests WHERE user_id = $1 AND status IN ('requested', 'processing')`,
      [userId],
    );
    if (existing.rowCount && existing.rowCount > 0) {
      throw new ConflictException({
        code: 'DELETION_ALREADY_PENDING',
        message: 'An account deletion request is already pending for this account.',
      });
    }

    const scheduledPurgeAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    return this.db.withTransaction(async (client) => {
      const inserted = await client.query<DeletionRow>(
        `INSERT INTO account_deletion_requests (user_id, reason, scheduled_purge_at)
         VALUES ($1, $2, $3)
         RETURNING id, status, reason, requested_at, scheduled_purge_at`,
        [userId, input.reason ?? null, scheduledPurgeAt],
      );
      await client.query(
        `UPDATE users SET status = 'deletion_pending', updated_at = NOW() WHERE id = $1`,
        [userId],
      );
      await client.query(
        `UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
        [userId],
      );
      await this.audit.record(
        {
          actorUserId: userId,
          actorRole: role,
          action: 'privacy.deletion_requested',
          targetType: 'user',
          targetId: userId,
          reason: input.reason ?? null,
          metadata: { scheduledPurgeAt: scheduledPurgeAt.toISOString() },
        },
        client,
      );
      const r = inserted.rows[0];
      return {
        id: r.id,
        status: r.status,
        reason: r.reason,
        requestedAt: r.requested_at.toISOString(),
        scheduledPurgeAt: r.scheduled_purge_at.toISOString(),
      };
    });
  }

  async cancelDeletion(userId: string, role: string): Promise<{ ok: true }> {
    const updated = await this.db.withTransaction(async (client) => {
      const res = await client.query(
        `UPDATE account_deletion_requests
         SET status = 'cancelled'
         WHERE user_id = $1 AND status = 'requested'
         RETURNING id`,
        [userId],
      );
      if (!res.rowCount) {
        return false;
      }
      await client.query(
        `UPDATE users SET status = 'active', updated_at = NOW() WHERE id = $1 AND status = 'deletion_pending'`,
        [userId],
      );
      await this.audit.record(
        {
          actorUserId: userId,
          actorRole: role,
          action: 'privacy.deletion_cancelled',
          targetType: 'user',
          targetId: userId,
        },
        client,
      );
      return true;
    });
    if (!updated) {
      throw new NotFoundException({
        code: 'NO_PENDING_DELETION',
        message: 'No cancellable account deletion request was found.',
      });
    }
    return { ok: true };
  }

  /**
   * Executes scheduled account deletions after the grace window passes (FR-01 / DPDP erasure):
   * - Anonymizes PII (`email`, `display_name`), wipes password hash & MFA secrets
   * - Revokes sessions, removes drafts/saved places, purges raw encrypted visit proofs
   * - Preserves immutable `audit_events` and `points_ledger` opaque UUID rows untouched
   */
  async purgeDueDeletedAccounts(): Promise<{ erasedCount: number }> {
    const dueRes = await this.db.query<{ id: string; user_id: string }>(
      `SELECT id, user_id
       FROM account_deletion_requests
       WHERE status = 'requested' AND scheduled_purge_at <= NOW()
       ORDER BY scheduled_purge_at ASC
       LIMIT 50`,
    );

    let erasedCount = 0;
    for (const req of dueRes.rows) {
      const done = await this.db.withTransaction(async (client) => {
        const locked = await client.query<{ status: string }>(
          'SELECT status FROM account_deletion_requests WHERE id = $1 FOR UPDATE',
          [req.id],
        );
        if (locked.rows[0]?.status !== 'requested') return false;

        await client.query(
          `UPDATE account_deletion_requests SET status = 'processing' WHERE id = $1`,
          [req.id],
        );

        const anonSuffix = `${req.user_id.slice(0, 8)}-${randomBytes(4).toString('hex')}`;
        await client.query(
          `UPDATE users
           SET email = $2,
               display_name = 'Deleted User',
               password_hash = 'deleted',
               mfa_enabled = FALSE,
               mfa_secret_enc = NULL,
               mfa_pending_secret_enc = NULL,
               age_verified_18_plus = FALSE,
               status = 'deleted',
               deleted_at = NOW(),
               updated_at = NOW()
           WHERE id = $1`,
          [req.user_id, `deleted-${anonSuffix}@anonymized.invalid`],
        );

        await client.query('DELETE FROM user_sessions WHERE user_id = $1', [req.user_id]);
        await client.query('DELETE FROM review_drafts WHERE user_id = $1', [req.user_id]);
        await client.query('DELETE FROM saved_places WHERE user_id = $1', [req.user_id]);
        await client.query(
          `UPDATE visits
           SET raw_proof_enc = NULL, raw_proof_purged_at = COALESCE(raw_proof_purged_at, NOW())
           WHERE user_id = $1`,
          [req.user_id],
        );
        await client.query(
          `UPDATE account_deletion_requests
           SET status = 'completed', completed_at = NOW()
           WHERE id = $1`,
          [req.id],
        );

        await this.audit.record(
          {
            actorUserId: null,
            actorRole: 'system',
            action: 'privacy.account_erased',
            targetType: 'user',
            targetId: req.user_id,
            metadata: { deletionRequestId: req.id },
          },
          client,
        );
        return true;
      });

      if (done) erasedCount += 1;
    }

    return { erasedCount };
  }
}
