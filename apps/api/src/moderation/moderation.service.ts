import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  AppealSummary,
  CreateAppealInput,
  CreateReportInput,
  ModerationDecisionInput,
  ReportSummary,
} from '@openreview/shared';
import { DatabaseService } from '../db/database.service';
import { AuditService } from '../audit/audit.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { VisitsService } from '../visits/visits.service';
import { RewardsService } from '../rewards/rewards.service';
import { recalculatePlaceAggregates } from '../reviews/reviews.service';
import type { AuthUser } from '../common/auth.types';

const URGENT_REASONS = new Set(['harassment', 'doxxing', 'threats', 'privacy_violation']);

@Injectable()
export class ModerationService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly analytics: AnalyticsService,
    private readonly visits: VisitsService,
    private readonly rewards: RewardsService,
  ) {}

  async createReport(userId: string, role: string, input: CreateReportInput): Promise<ReportSummary> {
    const priority = URGENT_REASONS.has(input.reasonCode) ? 'urgent' : 'normal';
    const slaHours = priority === 'urgent' ? 4 : 48;
    const slaDueAt = new Date(Date.now() + slaHours * 3600 * 1000);

    // Ensure target exists
    const tableMap = { review: 'reviews', place: 'places', media: 'review_media' } as const;
    const targetCheck = await this.db.query(
      `SELECT id FROM ${tableMap[input.targetType]} WHERE id = $1`,
      [input.targetId],
    );
    if (!targetCheck.rowCount) {
      throw new NotFoundException({ code: 'TARGET_NOT_FOUND', message: `Target ${input.targetType} not found.` });
    }

    const res = await this.db.query(
      `INSERT INTO reports (reporter_user_id, target_type, target_id, reason_code, details, priority, sla_due_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, target_type, target_id, reason_code, details, priority, status,
                 sla_due_at, resolution_reason, created_at`,
      [userId, input.targetType, input.targetId, input.reasonCode, input.details ?? null, priority, slaDueAt],
    );

    await this.audit.record({
      actorUserId: userId,
      actorRole: role,
      action: 'report.created',
      targetType: input.targetType,
      targetId: input.targetId,
      reason: input.reasonCode,
      metadata: { reportId: res.rows[0].id, priority },
    });

    const r = res.rows[0];
    return {
      id: r.id,
      targetType: r.target_type,
      targetId: r.target_id,
      reasonCode: r.reason_code,
      details: r.details,
      priority: r.priority,
      status: r.status,
      slaDueAt: (r.sla_due_at as Date).toISOString(),
      resolutionReason: r.resolution_reason,
      createdAt: (r.created_at as Date).toISOString(),
    };
  }

  async listMyReports(userId: string): Promise<ReportSummary[]> {
    const res = await this.db.query(
      `SELECT id, target_type, target_id, reason_code, details, priority, status,
              sla_due_at, resolution_reason, created_at
       FROM reports WHERE reporter_user_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [userId],
    );
    return res.rows.map((r) => ({
      id: r.id,
      targetType: r.target_type,
      targetId: r.target_id,
      reasonCode: r.reason_code,
      details: r.details,
      priority: r.priority,
      status: r.status,
      slaDueAt: (r.sla_due_at as Date).toISOString(),
      resolutionReason: r.resolution_reason,
      createdAt: (r.created_at as Date).toISOString(),
    }));
  }

  async createAppeal(userId: string, role: string, input: CreateAppealInput): Promise<AppealSummary> {
    const tableMap = { review: 'reviews', visit: 'visits', media: 'review_media' } as const;
    const ownerRes = await this.db.query<{ user_id: string }>(
      `SELECT user_id FROM ${tableMap[input.targetType]} WHERE id = $1`,
      [input.targetId],
    );
    if (!ownerRes.rows[0]) {
      throw new NotFoundException({ code: 'TARGET_NOT_FOUND', message: 'Target record not found.' });
    }
    if (ownerRes.rows[0].user_id !== userId) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You can only appeal your own items.' });
    }

    const dup = await this.db.query(
      `SELECT id FROM appeals WHERE user_id = $1 AND target_type = $2 AND target_id = $3 AND status = 'open'`,
      [userId, input.targetType, input.targetId],
    );
    if (dup.rowCount && dup.rowCount > 0) {
      throw new ConflictException({
        code: 'APPEAL_ALREADY_OPEN',
        message: 'An open appeal already exists for this item.',
      });
    }

    const res = await this.db.query(
      `INSERT INTO appeals (user_id, target_type, target_id, explanation)
       VALUES ($1, $2, $3, $4)
       RETURNING id, target_type, target_id, explanation, status, decision_reason, created_at, decided_at`,
      [userId, input.targetType, input.targetId, input.explanation],
    );

    await this.audit.record({
      actorUserId: userId,
      actorRole: role,
      action: 'appeal.created',
      targetType: input.targetType,
      targetId: input.targetId,
      metadata: { appealId: res.rows[0].id },
    });

    const r = res.rows[0];
    return {
      id: r.id,
      targetType: r.target_type,
      targetId: r.target_id,
      explanation: r.explanation,
      status: r.status,
      decisionReason: r.decision_reason,
      createdAt: (r.created_at as Date).toISOString(),
      decidedAt: r.decided_at ? (r.decided_at as Date).toISOString() : null,
    };
  }

  async listMyAppeals(userId: string): Promise<AppealSummary[]> {
    const res = await this.db.query(
      `SELECT id, target_type, target_id, explanation, status, decision_reason, created_at, decided_at
       FROM appeals WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [userId],
    );
    return res.rows.map((r) => ({
      id: r.id,
      targetType: r.target_type,
      targetId: r.target_id,
      explanation: r.explanation,
      status: r.status,
      decisionReason: r.decision_reason,
      createdAt: (r.created_at as Date).toISOString(),
      decidedAt: r.decided_at ? (r.decided_at as Date).toISOString() : null,
    }));
  }

  async getQueue() {
    const [reports, pendingReviews, pendingVisits, pendingMedia, openAppeals] = await Promise.all([
      this.db.query(
        `SELECT r.id, r.target_type, r.target_id, r.reason_code, r.details, r.priority, r.status,
                r.sla_due_at, r.created_at, u.display_name AS reporter_name
         FROM reports r
         JOIN users u ON u.id = r.reporter_user_id
         WHERE r.status IN ('open', 'in_review')
         ORDER BY CASE WHEN r.priority = 'urgent' THEN 0 ELSE 1 END, r.sla_due_at ASC
         LIMIT 50`,
      ),
      this.db.query(
        `SELECT r.id, r.place_id, p.name AS place_name, u.display_name AS author_name,
                r.stars, r.text, r.verification_label, r.risk_flags, r.status, r.created_at
         FROM reviews r
         JOIN places p ON p.id = r.place_id
         JOIN users u ON u.id = r.user_id
         WHERE r.status = 'pending_review'
         ORDER BY r.created_at ASC
         LIMIT 50`,
      ),
      this.db.query(
        `SELECT v.id, v.place_id, p.name AS place_name, u.display_name AS user_name,
                v.risk_band, v.failure_reason, v.distance_meters, v.accuracy_meters, v.created_at
         FROM visits v
         JOIN places p ON p.id = v.place_id
         JOIN users u ON u.id = v.user_id
         WHERE v.status = 'pending_manual_review'
         ORDER BY v.created_at ASC
         LIMIT 50`,
      ),
      this.db.query(
        `SELECT m.id, m.place_id, p.name AS place_name, m.mime_type, m.size_bytes,
                m.duplicate_warning, m.moderation_status, m.created_at
         FROM review_media m
         JOIN places p ON p.id = m.place_id
         WHERE m.moderation_status = 'pending_review'
         ORDER BY m.created_at ASC
         LIMIT 50`,
      ),
      this.db.query(
        `SELECT a.id, a.target_type, a.target_id, a.explanation, a.status, a.created_at,
                u.display_name AS appellant_name
         FROM appeals a
         JOIN users u ON u.id = a.user_id
         WHERE a.status = 'open'
         ORDER BY a.created_at ASC
         LIMIT 50`,
      ),
    ]);

    return {
      counts: {
        reports: reports.rowCount ?? 0,
        pendingReviews: pendingReviews.rowCount ?? 0,
        pendingVisits: pendingVisits.rowCount ?? 0,
        pendingMedia: pendingMedia.rowCount ?? 0,
        openAppeals: openAppeals.rowCount ?? 0,
      },
      reports: reports.rows,
      pendingReviews: pendingReviews.rows,
      pendingVisits: pendingVisits.rows,
      pendingMedia: pendingMedia.rows,
      openAppeals: openAppeals.rows,
    };
  }

  async decide(targetId: string, input: ModerationDecisionInput, moderator: AuthUser) {
    const result = await this.db.withTransaction(async (client) => {
      if (input.targetType === 'review') {
        const statusMap: Record<string, string | undefined> = {
          approve: 'published',
          restore: 'published',
          hide: 'hidden',
          remove: 'removed',
        };
        const nextStatus = statusMap[input.decision];
        if (!nextStatus) {
          throw new BadRequestException({ code: 'INVALID_DECISION', message: 'Invalid decision for review.' });
        }
        const res = await client.query<{ id: string; place_id: string }>(
          `UPDATE reviews SET status = $2, moderation_reason = $3, updated_at = NOW()
           WHERE id = $1 RETURNING id, place_id`,
          [targetId, nextStatus, input.reason],
        );
        if (!res.rows[0]) {
          throw new NotFoundException({ code: 'REVIEW_NOT_FOUND', message: 'Review not found.' });
        }
        await recalculatePlaceAggregates(client, res.rows[0].place_id);
        if (nextStatus === 'published') {
          await this.rewards.creditPendingForReview(client, targetId);
        } else if (nextStatus === 'removed' || nextStatus === 'hidden') {
          await this.rewards.reverseReviewReward(client, targetId, input.reason, moderator);
        }
      } else if (input.targetType === 'visit') {
        if (input.decision === 'verify') {
          const expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000);
          const res = await client.query(
            `UPDATE visits SET status = 'verified', verified_at = NOW(), expires_at = $2, updated_at = NOW()
             WHERE id = $1 RETURNING id`,
            [targetId, expiresAt],
          );
          if (!res.rowCount) {
            throw new NotFoundException({ code: 'VISIT_NOT_FOUND', message: 'Visit not found.' });
          }
          // Promote any linked reviews waiting on pending verification & credit eligible pending reward
          const promoted = await client.query<{ id: string; place_id: string }>(
            `UPDATE reviews
             SET verification_label = 'verified',
                 incentive_status = CASE WHEN disclosure_type = 'none' THEN 'eligible_pending_rewards' ELSE 'ineligible_conflicted' END,
                 updated_at = NOW()
             WHERE visit_id = $1 AND verification_label = 'pending_verification'
             RETURNING id, place_id`,
            [targetId],
          );
          for (const row of promoted.rows) {
            await recalculatePlaceAggregates(client, row.place_id);
            await this.rewards.creditPendingForReview(client, row.id);
          }
        } else if (input.decision === 'reject') {
          const res = await client.query(
            `UPDATE visits SET status = 'rejected', failure_reason = $2, updated_at = NOW()
             WHERE id = $1 RETURNING id`,
            [targetId, input.reason.slice(0, 120)],
          );
          if (!res.rowCount) {
            throw new NotFoundException({ code: 'VISIT_NOT_FOUND', message: 'Visit not found.' });
          }
          await client.query(
            `UPDATE reviews
             SET verification_label = 'unverified',
                 incentive_status = 'ineligible_unverified',
                 updated_at = NOW()
             WHERE visit_id = $1 AND verification_label = 'pending_verification'`,
            [targetId],
          );
        } else {
          throw new BadRequestException({ code: 'INVALID_DECISION', message: 'Invalid decision for visit.' });
        }
      } else if (input.targetType === 'media') {
        const nextStatus =
          input.decision === 'approve' ? 'approved' : input.decision === 'reject' ? 'rejected' : undefined;
        if (!nextStatus) {
          throw new BadRequestException({ code: 'INVALID_DECISION', message: 'Invalid decision for media.' });
        }
        const res = await client.query(
          `UPDATE review_media SET moderation_status = $2, moderation_reason = $3 WHERE id = $1 RETURNING id`,
          [targetId, nextStatus, input.reason],
        );
        if (!res.rowCount) {
          throw new NotFoundException({ code: 'MEDIA_NOT_FOUND', message: 'Media not found.' });
        }
      } else if (input.targetType === 'report') {
        const nextStatus =
          input.decision === 'dismiss'
            ? 'dismissed'
            : input.decision === 'action_taken'
              ? 'resolved_action'
              : undefined;
        if (!nextStatus) {
          throw new BadRequestException({ code: 'INVALID_DECISION', message: 'Invalid decision for report.' });
        }
        const res = await client.query(
          `UPDATE reports
           SET status = $2, resolution_reason = $3, resolved_by = $4, resolved_at = NOW()
           WHERE id = $1 RETURNING id`,
          [targetId, nextStatus, input.reason, moderator.id],
        );
        if (!res.rowCount) {
          throw new NotFoundException({ code: 'REPORT_NOT_FOUND', message: 'Report not found.' });
        }
      } else if (input.targetType === 'appeal') {
        const nextStatus =
          input.decision === 'uphold'
            ? 'upheld'
            : input.decision === 'overturn'
              ? 'overturned'
              : undefined;
        if (!nextStatus) {
          throw new BadRequestException({ code: 'INVALID_DECISION', message: 'Invalid decision for appeal.' });
        }
        const appealRes = await client.query<{ id: string; target_type: string; target_id: string }>(
          `UPDATE appeals
           SET status = $2, decision_reason = $3, decided_by = $4, decided_at = NOW()
           WHERE id = $1 RETURNING id, target_type, target_id`,
          [targetId, nextStatus, input.reason, moderator.id],
        );
        const appeal = appealRes.rows[0];
        if (!appeal) {
          throw new NotFoundException({ code: 'APPEAL_NOT_FOUND', message: 'Appeal not found.' });
        }
        // Overturning a moderation appeal restores the underlying review/visit/media automatically!
        if (nextStatus === 'overturned') {
          if (appeal.target_type === 'review') {
            const rev = await client.query<{ place_id: string }>(
              `UPDATE reviews SET status = 'published', moderation_reason = $2, updated_at = NOW()
               WHERE id = $1 RETURNING place_id`,
              [appeal.target_id, `Appeal overturned: ${input.reason}`],
            );
            if (rev.rows[0]) {
              await recalculatePlaceAggregates(client, rev.rows[0].place_id);
            }
          } else if (appeal.target_type === 'visit') {
            const expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000);
            await client.query(
              `UPDATE visits SET status = 'verified', verified_at = NOW(), expires_at = $2, updated_at = NOW()
               WHERE id = $1`,
              [appeal.target_id, expiresAt],
            );
          } else if (appeal.target_type === 'media') {
            await client.query(
              `UPDATE review_media SET moderation_status = 'approved', moderation_reason = $2 WHERE id = $1`,
              [appeal.target_id, `Appeal overturned: ${input.reason}`],
            );
          }
        }
      }

      await client.query(
        `INSERT INTO moderation_decisions (target_type, target_id, decision, reason, moderator_user_id, moderator_role)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [input.targetType, targetId, input.decision, input.reason, moderator.id, moderator.role],
      );

      await this.audit.record(
        {
          actorUserId: moderator.id,
          actorRole: moderator.role,
          action: `moderation.${input.targetType}.${input.decision}`,
          targetType: input.targetType,
          targetId,
          reason: input.reason,
        },
        client,
      );

      return { ok: true as const, targetType: input.targetType, targetId, decision: input.decision };
    });

    if (input.targetType === 'review' && (input.decision === 'approve' || input.decision === 'restore')) {
      await this.analytics
        .track({ eventName: 'review_approved', metadata: { decision: input.decision } }, moderator.id)
        .catch(() => {});
    } else if (input.targetType === 'report') {
      await this.analytics
        .track({ eventName: 'report_resolved', metadata: { decision: input.decision } }, moderator.id)
        .catch(() => {});
    }

    return result;
  }

  purgeExpiredProofs(forceAll = false) {
    return this.visits.purgeExpiredRawProofs(forceAll);
  }
}
