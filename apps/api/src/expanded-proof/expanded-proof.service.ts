import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import type {
  CreatePartnerQrInput,
  DecideReceiptInput,
  SubmitReceiptProofInput,
  VerifyQrVisitInput,
} from '@openreview/shared';
import { DatabaseService } from '../db/database.service';
import { AuditService } from '../audit/audit.service';
import { RewardsService } from '../rewards/rewards.service';
import { recalculatePlaceAggregates } from '../reviews/reviews.service';
import { sha256Hex } from '../common/crypto.util';
import type { AuthUser } from '../common/auth.types';

@Injectable()
export class ExpandedProofService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly rewards: RewardsService,
  ) {}

  async createPartnerQrToken(placeId: string, actor: AuthUser, input: CreatePartnerQrInput) {
    if (actor.role !== 'admin') {
      const owned = await this.db.query(
        `SELECT 1 FROM place_claims
         WHERE place_id = $1 AND merchant_user_id = $2 AND status = 'approved' LIMIT 1`,
        [placeId, actor.id],
      );
      if (!owned.rowCount) {
        throw new ForbiddenException({
          code: 'VENUE_NOT_APPROVED',
          message: 'Only approved venue owners or admins can issue partner QR tokens.',
        });
      }
    }

    const rawToken = `ORQR-${randomBytes(12).toString('base64url').toUpperCase()}`;
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + input.ttlMinutes * 60_000);

    const inserted = await this.db.query(
      `INSERT INTO partner_qr_tokens (place_id, created_by, token_hash, label, max_uses, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, place_id, label, max_uses, uses_count, expires_at, created_at`,
      [placeId, actor.id, tokenHash, input.label ?? null, input.maxUses, expiresAt],
    );

    await this.audit.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'qr_token.created',
      targetType: 'place',
      targetId: placeId,
      metadata: { tokenId: inserted.rows[0].id, ttlMinutes: input.ttlMinutes, maxUses: input.maxUses },
    });

    return {
      ...inserted.rows[0],
      /** Shown once to merchant/admin for display at the counter; only SHA-256 hash is stored! */
      qrToken: rawToken,
    };
  }

  async listPartnerQrTokens(placeId: string, actor: AuthUser) {
    if (actor.role !== 'admin') {
      const owned = await this.db.query(
        `SELECT 1 FROM place_claims
         WHERE place_id = $1 AND merchant_user_id = $2 AND status = 'approved' LIMIT 1`,
        [placeId, actor.id],
      );
      if (!owned.rowCount) {
        throw new ForbiddenException({ code: 'VENUE_NOT_APPROVED', message: 'Not approved owner.' });
      }
    }
    const res = await this.db.query(
      `SELECT id, place_id, label, max_uses, uses_count, expires_at, revoked_at, created_at
       FROM partner_qr_tokens
       WHERE place_id = $1
       ORDER BY created_at DESC
       LIMIT 20`,
      [placeId],
    );
    return res.rows;
  }

  async verifyByQr(user: AuthUser, input: VerifyQrVisitInput) {
    const tokenHash = sha256Hex(input.qrToken.trim());

    return this.db.withTransaction(async (client) => {
      const qrRes = await client.query<{
        id: string;
        place_id: string;
        max_uses: number;
        uses_count: number;
        expires_at: Date;
        revoked_at: Date | null;
      }>(
        `SELECT id, place_id, max_uses, uses_count, expires_at, revoked_at
         FROM partner_qr_tokens
         WHERE token_hash = $1
         FOR UPDATE`,
        [tokenHash],
      );
      const qr = qrRes.rows[0];
      if (!qr) {
        throw new NotFoundException({ code: 'QR_INVALID', message: 'Partner QR token not recognized.' });
      }
      if (qr.place_id !== input.placeId) {
        throw new BadRequestException({ code: 'QR_VENUE_MISMATCH', message: 'QR token is for another venue.' });
      }
      if (qr.revoked_at) {
        throw new BadRequestException({ code: 'QR_REVOKED', message: 'Partner QR token has been revoked.' });
      }
      if (qr.expires_at.getTime() <= Date.now()) {
        throw new BadRequestException({ code: 'QR_EXPIRED', message: 'Partner QR token has expired.' });
      }
      if (Number(qr.uses_count) >= Number(qr.max_uses)) {
        throw new ConflictException({ code: 'QR_EXHAUSTED', message: 'Partner QR token usage limit reached.' });
      }

      const alreadyUsed = await client.query(
        'SELECT 1 FROM partner_qr_redemptions WHERE token_id = $1 AND user_id = $2',
        [qr.id, user.id],
      );
      if (alreadyUsed.rowCount && alreadyUsed.rowCount > 0) {
        throw new ConflictException({
          code: 'QR_ALREADY_USED_BY_USER',
          message: 'You have already verified with this partner QR token.',
        });
      }

      const verifiedAt = new Date();
      const expiresAt = new Date(verifiedAt.getTime() + 7 * 24 * 3600 * 1000);
      const visitRes = await client.query(
        `INSERT INTO visits (
           user_id, place_id, evidence_type, status, risk_band, verified_at, expires_at
         )
         VALUES ($1, $2, 'partner_qr', 'verified', 'low', $3, $4)
         RETURNING id, place_id, evidence_type, status, risk_band, verified_at, expires_at, created_at`,
        [user.id, input.placeId, verifiedAt, expiresAt],
      );
      const visit = visitRes.rows[0];

      await client.query(
        'INSERT INTO partner_qr_redemptions (token_id, user_id, visit_id) VALUES ($1, $2, $3)',
        [qr.id, user.id, visit.id],
      );
      await client.query(
        'UPDATE partner_qr_tokens SET uses_count = uses_count + 1 WHERE id = $1',
        [qr.id],
      );

      await this.audit.record(
        {
          actorUserId: user.id,
          actorRole: user.role,
          action: 'visit.verified_partner_qr',
          targetType: 'visit',
          targetId: visit.id,
          metadata: { placeId: input.placeId, tokenId: qr.id },
        },
        client,
      );

      return visit;
    });
  }

  async submitReceiptProof(user: AuthUser, input: SubmitReceiptProofInput) {
    const normalizedRef = input.receiptReference.toLowerCase().replace(/[^a-z0-9]/g, '');
    const receiptRefHash = sha256Hex(`${input.placeId}:${input.receiptDate}:${normalizedRef}`);

    return this.db.withTransaction(async (client) => {
      const placeRes = await client.query('SELECT id FROM places WHERE id = $1 AND status = $2', [
        input.placeId,
        'active',
      ]);
      if (!placeRes.rowCount) {
        throw new NotFoundException({ code: 'PLACE_NOT_FOUND', message: 'Active place not found.' });
      }

      const dup = await client.query(
        'SELECT id FROM receipt_verifications WHERE receipt_ref_hash = $1',
        [receiptRefHash],
      );
      if (dup.rowCount && dup.rowCount > 0) {
        throw new ConflictException({
          code: 'DUPLICATE_RECEIPT',
          message: 'This receipt reference has already been submitted for verification.',
        });
      }

      if (input.mediaId) {
        const mediaCheck = await client.query(
          'SELECT id FROM review_media WHERE id = $1 AND user_id = $2',
          [input.mediaId, user.id],
        );
        if (!mediaCheck.rowCount) {
          throw new BadRequestException({ code: 'INVALID_MEDIA', message: 'Receipt image not found.' });
        }
        // Keep receipt images strictly private (never shown in public review feeds!)
        await client.query(
          `UPDATE review_media SET moderation_status = 'pending_review' WHERE id = $1`,
          [input.mediaId],
        );
      }

      const visitRes = await client.query<{ id: string }>(
        `INSERT INTO visits (user_id, place_id, evidence_type, status, risk_band, failure_reason)
         VALUES ($1, $2, 'receipt', 'pending_manual_review', 'medium', 'AWAITING_RECEIPT_REVIEW')
         RETURNING id`,
        [user.id, input.placeId],
      );
      const visitId = visitRes.rows[0].id;

      const receiptRes = await client.query(
        `INSERT INTO receipt_verifications (
           user_id, place_id, visit_id, media_id, receipt_ref_hash, receipt_date, notes, status
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending_review')
         RETURNING id, place_id, visit_id, receipt_date::text AS receipt_date, status, created_at`,
        [
          user.id,
          input.placeId,
          visitId,
          input.mediaId ?? null,
          receiptRefHash,
          input.receiptDate,
          input.notes ?? null,
        ],
      );

      await this.audit.record(
        {
          actorUserId: user.id,
          actorRole: user.role,
          action: 'receipt_proof.submitted',
          targetType: 'receipt_verification',
          targetId: receiptRes.rows[0].id,
          metadata: { placeId: input.placeId, visitId },
        },
        client,
      );

      return receiptRes.rows[0];
    });
  }

  async listMyReceipts(userId: string) {
    const res = await this.db.query(
      `SELECT rv.id, rv.place_id, p.name AS place_name, rv.visit_id,
              rv.receipt_date::text AS receipt_date, rv.status, rv.decision_reason, rv.created_at
       FROM receipt_verifications rv
       JOIN places p ON p.id = rv.place_id
       WHERE rv.user_id = $1
       ORDER BY rv.created_at DESC
       LIMIT 30`,
      [userId],
    );
    return res.rows;
  }

  async listAdminReceipts() {
    const res = await this.db.query(
      `SELECT rv.id, rv.place_id, p.name AS place_name, u.display_name AS user_name,
              rv.visit_id, rv.receipt_date::text AS receipt_date, rv.notes,
              rv.status, rv.decision_reason, rv.created_at
       FROM receipt_verifications rv
       JOIN places p ON p.id = rv.place_id
       JOIN users u ON u.id = rv.user_id
       ORDER BY CASE WHEN rv.status IN ('pending_review', 'disputed') THEN 0 ELSE 1 END,
                rv.created_at ASC
       LIMIT 50`,
    );
    return res.rows;
  }

  async decideReceipt(id: string, input: DecideReceiptInput, moderator: AuthUser) {
    return this.db.withTransaction(async (client) => {
      const nextStatus = input.decision === 'approve' ? 'approved' : 'rejected';
      const res = await client.query<{ id: string; visit_id: string; place_id: string }>(
        `UPDATE receipt_verifications
         SET status = $2, decision_reason = $3, reviewed_by = $4, reviewed_at = NOW()
         WHERE id = $1
         RETURNING id, visit_id, place_id`,
        [id, nextStatus, input.reason, moderator.id],
      );
      const receipt = res.rows[0];
      if (!receipt) {
        throw new NotFoundException({ code: 'RECEIPT_NOT_FOUND', message: 'Receipt proof not found.' });
      }

      if (nextStatus === 'approved') {
        const expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000);
        await client.query(
          `UPDATE visits SET status = 'verified', verified_at = NOW(), expires_at = $2, failure_reason = NULL, updated_at = NOW()
           WHERE id = $1`,
          [receipt.visit_id, expiresAt],
        );
        const promoted = await client.query<{ id: string; place_id: string }>(
          `UPDATE reviews
           SET verification_label = 'verified',
               incentive_status = CASE WHEN disclosure_type = 'none' THEN 'eligible_pending_rewards' ELSE 'ineligible_conflicted' END,
               updated_at = NOW()
           WHERE visit_id = $1 AND verification_label = 'pending_verification'
           RETURNING id, place_id`,
          [receipt.visit_id],
        );
        for (const r of promoted.rows) {
          await recalculatePlaceAggregates(client, r.place_id);
          await this.rewards.creditPendingForReview(client, r.id);
        }
      } else {
        await client.query(
          `UPDATE visits SET status = 'rejected', failure_reason = $2, updated_at = NOW() WHERE id = $1`,
          [receipt.visit_id, input.reason.slice(0, 120)],
        );
        await client.query(
          `UPDATE reviews
           SET verification_label = 'unverified',
               incentive_status = 'ineligible_unverified',
               updated_at = NOW()
           WHERE visit_id = $1 AND verification_label = 'pending_verification'`,
          [receipt.visit_id],
        );
      }

      await this.audit.record(
        {
          actorUserId: moderator.id,
          actorRole: moderator.role,
          action: `receipt_proof.${nextStatus}`,
          targetType: 'receipt_verification',
          targetId: id,
          reason: input.reason,
        },
        client,
      );

      return { id, status: nextStatus, visitId: receipt.visit_id };
    });
  }
}
