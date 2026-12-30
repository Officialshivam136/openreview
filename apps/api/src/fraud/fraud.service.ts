import { Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { ResolveFraudAlertInput } from '@openreview/shared';
import { DatabaseService } from '../db/database.service';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../common/auth.types';

export interface FraudAlertInput {
  alertType:
    | 'duplicate_text'
    | 'duplicate_media'
    | 'impossible_travel'
    | 'high_velocity_checks'
    | 'challenge_replay'
    | 'burst_reviews'
    | 'manual_flag';
  severity: 'low' | 'medium' | 'high';
  userId?: string | null;
  placeId?: string | null;
  targetType: string;
  targetId: string;
  summary: string;
}

@Injectable()
export class FraudService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async recordAlert(input: FraudAlertInput, client?: PoolClient): Promise<void> {
    const sql = `
      INSERT INTO fraud_alerts (alert_type, severity, user_id, place_id, target_type, target_id, summary)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
    `;
    const params = [
      input.alertType,
      input.severity,
      input.userId ?? null,
      input.placeId ?? null,
      input.targetType,
      input.targetId,
      input.summary,
    ];
    if (client) {
      await client.query(sql, params);
    } else {
      await this.db.query(sql, params);
    }
  }

  async listAlerts() {
    const res = await this.db.query(
      `SELECT f.*, p.name AS place_name, u.display_name AS user_name
       FROM fraud_alerts f
       LEFT JOIN places p ON p.id = f.place_id
       LEFT JOIN users u ON u.id = f.user_id
       ORDER BY CASE WHEN f.status = 'open' THEN 0 ELSE 1 END,
                CASE f.severity WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END,
                f.created_at DESC
       LIMIT 100`,
    );
    return res.rows;
  }

  async resolveAlert(id: string, input: ResolveFraudAlertInput, actor: AuthUser) {
    const res = await this.db.query(
      `UPDATE fraud_alerts
       SET status = $2, resolution_note = $3, resolved_by = $4, resolved_at = NOW()
       WHERE id = $1
       RETURNING id, status, resolution_note`,
      [id, input.status, input.resolutionNote, actor.id],
    );
    if (!res.rows[0]) {
      throw new NotFoundException({ code: 'ALERT_NOT_FOUND', message: 'Fraud alert not found.' });
    }
    await this.audit.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: `fraud.alert_${input.status}`,
      targetType: 'fraud_alert',
      targetId: id,
      reason: input.resolutionNote,
    });
    return res.rows[0];
  }

  async getPilotScorecard() {
    const [weeklyVerified, activation, openFraud, reportsStats, redemptionsStats] = await Promise.all([
      this.db.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
         FROM reviews
         WHERE status = 'published'
           AND verification_label IN ('verified_recent', 'verified')
           AND created_at > NOW() - INTERVAL '7 days'`,
      ),
      this.db.query<{ total_users: number; active_contributors: number }>(
        `SELECT
           COUNT(*)::int AS total_users,
           COUNT(*) FILTER (WHERE EXISTS (
             SELECT 1 FROM reviews r WHERE r.user_id = u.id
           ))::int AS active_contributors
         FROM users u WHERE role = 'consumer'`,
      ),
      this.db.query<{ open_alerts: number; reversed_reviews: number; rewarded_reviews: number }>(
        `SELECT
           (SELECT COUNT(*)::int FROM fraud_alerts WHERE status = 'open') AS open_alerts,
           (SELECT COUNT(*)::int FROM reviews WHERE incentive_status = 'reversed') AS reversed_reviews,
           (SELECT COUNT(DISTINCT review_id)::int FROM points_ledger WHERE event_type = 'review_pending') AS rewarded_reviews`,
      ),
      this.db.query<{ open_reports: number; resolved_reports: number }>(
        `SELECT
           COUNT(*) FILTER (WHERE status IN ('open', 'in_review'))::int AS open_reports,
           COUNT(*) FILTER (WHERE status IN ('resolved_action', 'dismissed'))::int AS resolved_reports
         FROM reports`,
      ),
      this.db.query<{ issued: number; redeemed: number; refunded: number }>(
        `SELECT
           COUNT(*) FILTER (WHERE status = 'issued')::int AS issued,
           COUNT(*) FILTER (WHERE status = 'redeemed')::int AS redeemed,
           COUNT(*) FILTER (WHERE status = 'failed_refunded')::int AS refunded
         FROM redemptions`,
      ),
    ]);

    const rewarded = Number(openFraud.rows[0]?.rewarded_reviews ?? 0);
    const reversed = Number(openFraud.rows[0]?.reversed_reviews ?? 0);
    const totalConsumers = Number(activation.rows[0]?.total_users ?? 0);
    const contributors = Number(activation.rows[0]?.active_contributors ?? 0);

    return {
      weeklyApprovedVerifiedReviews: Number(weeklyVerified.rows[0]?.count ?? 0),
      targetWeeklyVerifiedReviews: 150,
      activationRatePct: totalConsumers > 0 ? Number(((contributors / totalConsumers) * 100).toFixed(1)) : 0,
      targetActivationRatePct: 25,
      fraudReversalRatePct: rewarded > 0 ? Number(((reversed / rewarded) * 100).toFixed(2)) : 0,
      targetFraudRatePctMax: 2,
      openFraudAlerts: Number(openFraud.rows[0]?.open_alerts ?? 0),
      openReports: Number(reportsStats.rows[0]?.open_reports ?? 0),
      resolvedReports: Number(reportsStats.rows[0]?.resolved_reports ?? 0),
      redemptions: redemptionsStats.rows[0],
    };
  }
}
