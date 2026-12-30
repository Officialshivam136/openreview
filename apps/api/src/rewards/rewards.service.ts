import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import type { PoolClient } from 'pg';
import type {
  OfferSummary,
  ProgramControls,
  RedeemOfferInput,
  RedemptionSummary,
  UpdateProgramControlsInput,
  WalletResponse,
} from '@openreview/shared';
import { APP_CONFIG, type AppConfig } from '../config/env';
import { DatabaseService } from '../db/database.service';
import { AuditService } from '../audit/audit.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { decryptAesGcm, encryptAesGcm, sha256Hex } from '../common/crypto.util';
import type { AuthUser } from '../common/auth.types';

function generateVoucherCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(12);
  let raw = '';
  for (const b of bytes) {
    raw += alphabet[b % alphabet.length];
  }
  return `OR-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

function mapControls(row: Record<string, unknown>): ProgramControls {
  return {
    rewardsPaused: Boolean(row.rewards_paused),
    redemptionsPaused: Boolean(row.redemptions_paused),
    pointsVerifiedReview: Number(row.points_verified_review),
    pointsPhotoBonus: Number(row.points_photo_bonus),
    dailyCapPoints: Number(row.daily_cap_points),
    monthlyCapPoints: Number(row.monthly_cap_points),
    settlementDelayHours: Number(row.settlement_delay_hours),
    repeatPlaceCooldownDays: Number(row.repeat_place_cooldown_days),
    minRewardAgeYears: Number(row.min_reward_age_years),
    pointValueInr: Number(row.point_value_inr),
    globalBudgetMaxPoints: Number(row.global_budget_max_points),
    globalBudgetAllocatedPoints: Number(row.global_budget_allocated_points),
  };
}

@Injectable()
export class RewardsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RewardsService.name);
  private settleTimer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly analytics: AnalyticsService,
  ) {}

  onModuleInit() {
    this.settleTimer = setInterval(() => {
      this.settlePendingRewards(false).catch((err) =>
        this.logger.warn(`Settlement worker error: ${(err as Error).message}`),
      );
    }, 15 * 60 * 1000);
    this.settleTimer.unref();
  }

  onModuleDestroy() {
    if (this.settleTimer) {
      clearInterval(this.settleTimer);
      this.settleTimer = null;
    }
  }

  async getControls(): Promise<ProgramControls> {
    const res = await this.db.query('SELECT * FROM program_controls WHERE id = 1');
    return mapControls(res.rows[0]);
  }

  async updateControls(input: UpdateProgramControlsInput, actor: AuthUser): Promise<ProgramControls> {
    const res = await this.db.query(
      `UPDATE program_controls
       SET rewards_paused = COALESCE($1, rewards_paused),
           redemptions_paused = COALESCE($2, redemptions_paused),
           points_verified_review = COALESCE($3, points_verified_review),
           points_photo_bonus = COALESCE($4, points_photo_bonus),
           daily_cap_points = COALESCE($5, daily_cap_points),
           monthly_cap_points = COALESCE($6, monthly_cap_points),
           settlement_delay_hours = COALESCE($7, settlement_delay_hours),
           repeat_place_cooldown_days = COALESCE($8, repeat_place_cooldown_days),
           point_value_inr = COALESCE($9, point_value_inr),
           global_budget_max_points = COALESCE($10, global_budget_max_points),
           updated_at = NOW()
       WHERE id = 1
       RETURNING *`,
      [
        input.rewardsPaused ?? null,
        input.redemptionsPaused ?? null,
        input.pointsVerifiedReview ?? null,
        input.pointsPhotoBonus ?? null,
        input.dailyCapPoints ?? null,
        input.monthlyCapPoints ?? null,
        input.settlementDelayHours ?? null,
        input.repeatPlaceCooldownDays ?? null,
        input.pointValueInr ?? null,
        input.globalBudgetMaxPoints ?? null,
      ],
    );
    await this.audit.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'rewards.controls_updated',
      targetType: 'program_controls',
      targetId: '1',
      metadata: { ...input },
    });
    return mapControls(res.rows[0]);
  }

  /**
   * Idempotently credits pending reward points for an approved verified review.
   * Equal points regardless of star rating (1★..5★). Enforces pause switch, caps,
   * 30-day place cooldown, owner/conflict exclusion, and hard global budget server-side.
   */
  async creditPendingForReview(
    client: PoolClient,
    reviewId: string,
  ): Promise<{ grantedPoints: number; reason: string }> {
    const revRes = await client.query<{
      id: string;
      user_id: string;
      place_id: string;
      stars: number;
      verification_label: string;
      disclosure_type: string;
      status: string;
      role: string;
      has_approved_photo: boolean;
    }>(
      `SELECT r.id, r.user_id, r.place_id, r.stars, r.verification_label,
              r.disclosure_type, r.status, u.role,
              EXISTS(
                SELECT 1 FROM review_media m
                WHERE m.review_id = r.id AND m.moderation_status = 'approved'
              ) AS has_approved_photo
       FROM reviews r
       JOIN users u ON u.id = r.user_id
       WHERE r.id = $1`,
      [reviewId],
    );
    const rev = revRes.rows[0];
    if (!rev) return { grantedPoints: 0, reason: 'review_not_found' };
    if (rev.status !== 'published') return { grantedPoints: 0, reason: 'not_published' };
    if (!['verified_recent', 'verified'].includes(rev.verification_label)) {
      return { grantedPoints: 0, reason: 'unverified' };
    }
    if (rev.disclosure_type !== 'none') {
      await client.query(`UPDATE reviews SET incentive_status = 'ineligible_conflicted' WHERE id = $1`, [
        reviewId,
      ]);
      return { grantedPoints: 0, reason: 'conflicted' };
    }

    // Check owner/staff exclusion via approved place claim or merchant role
    const claimRes = await client.query(
      `SELECT 1 FROM place_claims
       WHERE place_id = $1 AND merchant_user_id = $2 AND status = 'approved' LIMIT 1`,
      [rev.place_id, rev.user_id],
    );
    if (rev.role === 'merchant' || (claimRes.rowCount ?? 0) > 0) {
      await client.query(`UPDATE reviews SET incentive_status = 'ineligible_conflicted' WHERE id = $1`, [
        reviewId,
      ]);
      return { grantedPoints: 0, reason: 'owner_or_merchant_ineligible' };
    }

    // Serialize global budget & read policy atomically
    const ctrlRes = await client.query('SELECT * FROM program_controls WHERE id = 1 FOR UPDATE');
    const ctrl = mapControls(ctrlRes.rows[0]);
    if (ctrl.rewardsPaused) {
      await client.query(`UPDATE reviews SET incentive_status = 'ineligible_cap' WHERE id = $1`, [
        reviewId,
      ]);
      return { grantedPoints: 0, reason: 'rewards_paused' };
    }

    // Serialize per-user caps
    await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [rev.user_id]);

    // Idempotency check
    const baseKey = `review_reward:${reviewId}`;
    const alreadyRes = await client.query(
      'SELECT 1 FROM points_ledger WHERE idempotency_key = $1',
      [baseKey],
    );
    if (alreadyRes.rowCount && alreadyRes.rowCount > 0) {
      return { grantedPoints: 0, reason: 'already_credited' };
    }

    // Repeat-place cooldown (default 30 days)
    if (ctrl.repeatPlaceCooldownDays > 0) {
      const coolRes = await client.query(
        `SELECT 1 FROM points_ledger
         WHERE user_id = $1
           AND place_id = $2
           AND event_type = 'review_pending'
           AND created_at > NOW() - ($3 || ' days')::interval
           AND NOT EXISTS (
             SELECT 1 FROM points_ledger rv
             WHERE rv.review_id = points_ledger.review_id AND rv.event_type = 'review_reversed'
           )
         LIMIT 1`,
        [rev.user_id, rev.place_id, String(ctrl.repeatPlaceCooldownDays)],
      );
      if (coolRes.rowCount && coolRes.rowCount > 0) {
        await client.query(`UPDATE reviews SET incentive_status = 'ineligible_cap' WHERE id = $1`, [
          reviewId,
        ]);
        return { grantedPoints: 0, reason: 'place_cooldown_30d' };
      }
    }

    const baseAmount = ctrl.pointsVerifiedReview;
    const photoAmount = rev.has_approved_photo ? ctrl.pointsPhotoBonus : 0;
    const totalGrant = baseAmount + photoAmount;
    if (totalGrant <= 0) {
      return { grantedPoints: 0, reason: 'zero_reward_config' };
    }

    // Daily & monthly earned caps (net of reversed entries)
    const capRes = await client.query<{ daily_used: number; monthly_used: number }>(
      `SELECT
         COALESCE(SUM(amount) FILTER (
           WHERE created_at > NOW() - INTERVAL '1 day'
             AND event_type IN ('review_pending', 'photo_bonus_pending', 'review_reversed', 'photo_bonus_reversed')
         ), 0)::int AS daily_used,
         COALESCE(SUM(amount) FILTER (
           WHERE created_at > NOW() - INTERVAL '30 days'
             AND event_type IN ('review_pending', 'photo_bonus_pending', 'review_reversed', 'photo_bonus_reversed')
         ), 0)::int AS monthly_used
       FROM points_ledger
       WHERE user_id = $1`,
      [rev.user_id],
    );
    const dailyUsed = Math.max(0, Number(capRes.rows[0]?.daily_used ?? 0));
    const monthlyUsed = Math.max(0, Number(capRes.rows[0]?.monthly_used ?? 0));

    if (dailyUsed + baseAmount > ctrl.dailyCapPoints || monthlyUsed + baseAmount > ctrl.monthlyCapPoints) {
      await client.query(`UPDATE reviews SET incentive_status = 'ineligible_cap' WHERE id = $1`, [
        reviewId,
      ]);
      return { grantedPoints: 0, reason: 'user_cap_reached' };
    }

    const grantPhoto =
      photoAmount > 0 &&
      dailyUsed + baseAmount + photoAmount <= ctrl.dailyCapPoints &&
      monthlyUsed + baseAmount + photoAmount <= ctrl.monthlyCapPoints;
    const finalTotal = baseAmount + (grantPhoto ? photoAmount : 0);

    // Hard global campaign budget check
    if (ctrl.globalBudgetAllocatedPoints + finalTotal > ctrl.globalBudgetMaxPoints) {
      await client.query(`UPDATE reviews SET incentive_status = 'ineligible_cap' WHERE id = $1`, [
        reviewId,
      ]);
      return { grantedPoints: 0, reason: 'global_budget_exhausted' };
    }

    const settleAfter = new Date(Date.now() + ctrl.settlementDelayHours * 3600 * 1000);

    await client.query(
      `INSERT INTO points_ledger (
         user_id, event_type, amount, state, review_id, place_id,
         idempotency_key, note, settle_after
       )
       VALUES ($1, 'review_pending', $2, 'pending', $3, $4, $5, $6, $7)`,
      [
        rev.user_id,
        baseAmount,
        reviewId,
        rev.place_id,
        baseKey,
        'Approved verified review (equal points for 1–5★)',
        settleAfter,
      ],
    );

    if (grantPhoto) {
      await client.query(
        `INSERT INTO points_ledger (
           user_id, event_type, amount, state, review_id, place_id,
           idempotency_key, note, settle_after
         )
         VALUES ($1, 'photo_bonus_pending', $2, 'pending', $3, $4, $5, $6, $7)`,
        [
          rev.user_id,
          photoAmount,
          reviewId,
          rev.place_id,
          `photo_bonus:${reviewId}`,
          'Optional approved photo bonus',
          settleAfter,
        ],
      );
    }

    await client.query(
      `UPDATE program_controls
       SET global_budget_allocated_points = global_budget_allocated_points + $1,
           updated_at = NOW()
       WHERE id = 1`,
      [finalTotal],
    );

    await client.query(`UPDATE reviews SET incentive_status = 'pending_check' WHERE id = $1`, [
      reviewId,
    ]);

    return { grantedPoints: finalTotal, reason: 'credited_pending' };
  }

  /** Settles eligible pending points -> available via append-only double-entry rows. */
  async settlePendingRewards(ignoreDelay = false): Promise<{ settledCount: number; settledPoints: number }> {
    const candidates = await this.db.query<{
      id: string;
      user_id: string;
      event_type: string;
      amount: number;
      review_id: string | null;
      place_id: string | null;
    }>(
      ignoreDelay
        ? `SELECT l.id, l.user_id, l.event_type, l.amount, l.review_id, l.place_id
           FROM points_ledger l
           LEFT JOIN reviews r ON r.id = l.review_id
           WHERE l.event_type IN ('review_pending', 'photo_bonus_pending')
             AND l.state = 'pending'
             AND NOT EXISTS (
               SELECT 1 FROM points_ledger s WHERE s.idempotency_key = 'settle_release:' || l.id::text
             )
             AND NOT EXISTS (
               SELECT 1 FROM points_ledger rv WHERE rv.idempotency_key = 'reverse_of:' || l.id::text
             )
             AND (r.id IS NULL OR r.status = 'published')
           ORDER BY l.created_at ASC
           LIMIT 200`
        : `SELECT l.id, l.user_id, l.event_type, l.amount, l.review_id, l.place_id
           FROM points_ledger l
           LEFT JOIN reviews r ON r.id = l.review_id
           WHERE l.event_type IN ('review_pending', 'photo_bonus_pending')
             AND l.state = 'pending'
             AND l.settle_after <= NOW()
             AND NOT EXISTS (
               SELECT 1 FROM points_ledger s WHERE s.idempotency_key = 'settle_release:' || l.id::text
             )
             AND NOT EXISTS (
               SELECT 1 FROM points_ledger rv WHERE rv.idempotency_key = 'reverse_of:' || l.id::text
             )
             AND (r.id IS NULL OR r.status = 'published')
           ORDER BY l.created_at ASC
           LIMIT 200`,
    );

    let settledCount = 0;
    let settledPoints = 0;

    for (const entry of candidates.rows) {
      const done = await this.db.withTransaction(async (client) => {
        const releaseKey = `settle_release:${entry.id}`;
        const exists = await client.query('SELECT 1 FROM points_ledger WHERE idempotency_key = $1', [
          releaseKey,
        ]);
        if (exists.rowCount && exists.rowCount > 0) return false;

        await client.query(
          `INSERT INTO points_ledger (
             user_id, event_type, amount, state, review_id, place_id, idempotency_key, note
           )
           VALUES ($1, 'pending_released', $2, 'pending', $3, $4, $5, 'Settled to available balance')`,
          [entry.user_id, -entry.amount, entry.review_id, entry.place_id, releaseKey],
        );

        const availableEvent =
          entry.event_type === 'photo_bonus_pending' ? 'photo_bonus_available' : 'review_available';
        await client.query(
          `INSERT INTO points_ledger (
             user_id, event_type, amount, state, review_id, place_id, idempotency_key, note
           )
           VALUES ($1, $2, $3, 'available', $4, $5, $6, 'Settled verified review reward')`,
          [
            entry.user_id,
            availableEvent,
            entry.amount,
            entry.review_id,
            entry.place_id,
            `settle_credit:${entry.id}`,
          ],
        );

        if (entry.review_id && entry.event_type === 'review_pending') {
          await client.query(`UPDATE reviews SET incentive_status = 'rewarded' WHERE id = $1`, [
            entry.review_id,
          ]);
        }
        return true;
      });

      if (done) {
        settledCount += 1;
        settledPoints += entry.amount;
        if (entry.event_type === 'review_pending') {
          await this.analytics
            .track(
              {
                eventName: 'points_credited',
                placeId: entry.place_id ?? undefined,
                metadata: { points: entry.amount },
              },
              entry.user_id,
            )
            .catch(() => {});
        }
      }
    }

    return { settledCount, settledPoints };
  }

  /** Reverses pending or settled rewards for a review via append-only offsetting rows. */
  async reverseReviewReward(
    client: PoolClient,
    reviewId: string,
    reason: string,
    actor?: AuthUser,
  ): Promise<{ reversedPoints: number }> {
    const entries = await client.query<{
      id: string;
      user_id: string;
      event_type: string;
      amount: number;
      place_id: string | null;
      already_settled: boolean;
    }>(
      `SELECT l.id, l.user_id, l.event_type, l.amount, l.place_id,
              EXISTS(
                SELECT 1 FROM points_ledger s WHERE s.idempotency_key = 'settle_release:' || l.id::text
              ) AS already_settled
       FROM points_ledger l
       WHERE l.review_id = $1
         AND l.event_type IN ('review_pending', 'photo_bonus_pending')
         AND NOT EXISTS (
           SELECT 1 FROM points_ledger rv WHERE rv.idempotency_key = 'reverse_of:' || l.id::text
         )`,
      [reviewId],
    );

    let reversedPoints = 0;
    for (const e of entries.rows) {
      const targetState = e.already_settled ? 'available' : 'pending';
      const revEvent =
        e.event_type === 'photo_bonus_pending' ? 'photo_bonus_reversed' : 'review_reversed';

      await client.query(
        `INSERT INTO points_ledger (
           user_id, event_type, amount, state, review_id, place_id, idempotency_key, note
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          e.user_id,
          revEvent,
          -e.amount,
          targetState,
          reviewId,
          e.place_id,
          `reverse_of:${e.id}`,
          `Reversed: ${reason.slice(0, 120)}`,
        ],
      );
      reversedPoints += e.amount;
    }

    if (reversedPoints > 0) {
      await client.query(
        `UPDATE program_controls
         SET global_budget_allocated_points = GREATEST(0, global_budget_allocated_points - $1),
             updated_at = NOW()
         WHERE id = 1`,
        [reversedPoints],
      );
      await client.query(`UPDATE reviews SET incentive_status = 'reversed' WHERE id = $1`, [
        reviewId,
      ]);
      await this.audit.record(
        {
          actorUserId: actor?.id ?? null,
          actorRole: actor?.role ?? 'system',
          action: 'rewards.review_reversed',
          targetType: 'review',
          targetId: reviewId,
          reason,
          metadata: { reversedPoints },
        },
        client,
      );
    }

    return { reversedPoints };
  }

  async reverseReviewByAdmin(reviewId: string, reason: string, actor: AuthUser) {
    return this.db.withTransaction((client) => this.reverseReviewReward(client, reviewId, reason, actor));
  }

  async listPublicOffers(): Promise<OfferSummary[]> {
    const res = await this.db.query(
      `SELECT o.*, p.name AS place_name, p.slug AS place_slug
       FROM offers o
       LEFT JOIN places p ON p.id = o.place_id
       WHERE o.status = 'active' AND o.expires_at > NOW() AND o.inventory_remaining > 0
       ORDER BY o.cost_points ASC, o.expires_at ASC`,
    );
    return res.rows.map((r) => ({
      id: r.id,
      placeId: r.place_id,
      placeName: r.place_name,
      placeSlug: r.place_slug,
      title: r.title,
      description: r.description,
      terms: r.terms,
      fundingSource: r.funding_source,
      costPoints: Number(r.cost_points),
      faceValueInr: Number(r.face_value_inr),
      inventoryTotal: Number(r.inventory_total),
      inventoryRemaining: Number(r.inventory_remaining),
      status: r.status,
      expiresAt: (r.expires_at as Date).toISOString(),
    }));
  }

  async getWallet(userId: string): Promise<WalletResponse> {
    const [controls, userRes, aggRes, ledgerRes, redemptionsRes] = await Promise.all([
      this.getControls(),
      this.db.query<{ age_verified_18_plus: boolean }>(
        'SELECT age_verified_18_plus FROM users WHERE id = $1',
        [userId],
      ),
      this.db.query<{
        available_balance: number;
        pending_balance: number;
        lifetime_earned: number;
        lifetime_redeemed: number;
        lifetime_reversed: number;
        daily_earned: number;
        monthly_earned: number;
      }>(
        `SELECT
           COALESCE(SUM(amount) FILTER (WHERE state = 'available'), 0)::int AS available_balance,
           COALESCE(SUM(amount) FILTER (WHERE state = 'pending'), 0)::int AS pending_balance,
           COALESCE(SUM(amount) FILTER (WHERE event_type IN ('review_pending', 'photo_bonus_pending', 'admin_adjustment') AND amount > 0), 0)::int AS lifetime_earned,
           COALESCE(ABS(SUM(amount) FILTER (WHERE event_type = 'redemption_debit')), 0)::int
             - COALESCE(SUM(amount) FILTER (WHERE event_type = 'redemption_refund'), 0)::int AS lifetime_redeemed,
           COALESCE(ABS(SUM(amount) FILTER (WHERE event_type IN ('review_reversed', 'photo_bonus_reversed'))), 0)::int AS lifetime_reversed,
           COALESCE(SUM(amount) FILTER (
             WHERE created_at > NOW() - INTERVAL '1 day'
               AND event_type IN ('review_pending', 'photo_bonus_pending', 'review_reversed', 'photo_bonus_reversed')
           ), 0)::int AS daily_earned,
           COALESCE(SUM(amount) FILTER (
             WHERE created_at > NOW() - INTERVAL '30 days'
               AND event_type IN ('review_pending', 'photo_bonus_pending', 'review_reversed', 'photo_bonus_reversed')
           ), 0)::int AS monthly_earned
         FROM points_ledger
         WHERE user_id = $1`,
        [userId],
      ),
      this.db.query(
        `SELECT id, event_type, amount, state, review_id, redemption_id, note, settle_after, created_at
         FROM points_ledger
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT 50`,
        [userId],
      ),
      this.db.query(
        `SELECT r.*, o.title AS offer_title, p.name AS place_name
         FROM redemptions r
         JOIN offers o ON o.id = r.offer_id
         LEFT JOIN places p ON p.id = o.place_id
         WHERE r.user_id = $1
         ORDER BY r.created_at DESC
         LIMIT 50`,
        [userId],
      ),
    ]);

    const agg = aggRes.rows[0];
    return {
      availableBalance: Number(agg?.available_balance ?? 0),
      pendingBalance: Number(agg?.pending_balance ?? 0),
      lifetimeEarned: Number(agg?.lifetime_earned ?? 0),
      lifetimeRedeemed: Math.max(0, Number(agg?.lifetime_redeemed ?? 0)),
      lifetimeReversed: Number(agg?.lifetime_reversed ?? 0),
      dailyEarned: Math.max(0, Number(agg?.daily_earned ?? 0)),
      dailyCap: controls.dailyCapPoints,
      monthlyEarned: Math.max(0, Number(agg?.monthly_earned ?? 0)),
      monthlyCap: controls.monthlyCapPoints,
      ageVerified18Plus: Boolean(userRes.rows[0]?.age_verified_18_plus),
      rewardsPaused: controls.rewardsPaused,
      redemptionsPaused: controls.redemptionsPaused,
      pointValueInr: controls.pointValueInr,
      ledger: ledgerRes.rows.map((l) => ({
        id: l.id,
        eventType: l.event_type,
        amount: Number(l.amount),
        state: l.state,
        reviewId: l.review_id,
        redemptionId: l.redemption_id,
        note: l.note,
        settleAfter: l.settle_after ? (l.settle_after as Date).toISOString() : null,
        createdAt: (l.created_at as Date).toISOString(),
      })),
      redemptions: redemptionsRes.rows.map((r) => this.mapRedemption(r)),
    };
  }

  private mapRedemption(row: Record<string, unknown>): RedemptionSummary {
    let voucherCode: string | null = null;
    if (row.code_enc && (row.status === 'issued' || row.status === 'redeemed')) {
      try {
        voucherCode = decryptAesGcm(String(row.code_enc), this.config.rawProofEncryptionKey);
      } catch {
        voucherCode = null;
      }
    }
    return {
      id: String(row.id),
      offerId: String(row.offer_id),
      offerTitle: String(row.offer_title ?? ''),
      placeName: row.place_name ? String(row.place_name) : null,
      costPoints: Number(row.cost_points),
      status: row.status as RedemptionSummary['status'],
      voucherCode,
      codeLast4: row.code_last4 ? String(row.code_last4) : null,
      failureReason: row.failure_reason ? String(row.failure_reason) : null,
      expiresAt: (row.expires_at as Date).toISOString(),
      validatedAt: row.validated_at ? (row.validated_at as Date).toISOString() : null,
      createdAt: (row.created_at as Date).toISOString(),
    };
  }

  /**
   * Atomic offer redemption (FR-07):
   * - Idempotent replay returns existing redemption without double-debiting
   * - Row-locks user & offer to prevent concurrent balance/inventory races
   * - Failure during voucher issuance automatically refunds points once & restores inventory
   */
  async redeemOffer(
    userId: string,
    role: string,
    input: RedeemOfferInput,
    headerIdempotencyKey?: string,
  ): Promise<RedemptionSummary> {
    const idempotencyKey = (headerIdempotencyKey?.trim() || input.idempotencyKey?.trim() || '');
    if (idempotencyKey.length < 8) {
      throw new BadRequestException({
        code: 'IDEMPOTENCY_KEY_REQUIRED',
        message: 'Provide an Idempotency-Key header or idempotencyKey (min 8 characters).',
      });
    }

    const result = await this.db.withTransaction(async (client) => {
      // 1. Idempotency replay check
      const existingRes = await client.query(
        `SELECT r.*, o.title AS offer_title, p.name AS place_name
         FROM redemptions r
         JOIN offers o ON o.id = r.offer_id
         LEFT JOIN places p ON p.id = o.place_id
         WHERE r.idempotency_key = $1`,
        [idempotencyKey],
      );
      if (existingRes.rows[0]) {
        if (existingRes.rows[0].user_id !== userId) {
          throw new ConflictException({ code: 'IDEMPOTENCY_CONFLICT', message: 'Key already used.' });
        }
        return this.mapRedemption(existingRes.rows[0]);
      }

      // 2. Check pause switch
      const ctrlRes = await client.query('SELECT * FROM program_controls WHERE id = 1 FOR SHARE');
      const ctrl = mapControls(ctrlRes.rows[0]);
      if (ctrl.redemptionsPaused) {
        throw new ForbiddenException({
          code: 'REDEMPTIONS_PAUSED',
          message: 'Voucher redemptions are temporarily paused.',
        });
      }

      // 3. Serialize per-user wallet balance & verify 18+ eligibility
      const userRes = await client.query<{ age_verified_18_plus: boolean }>(
        'SELECT age_verified_18_plus FROM users WHERE id = $1 FOR UPDATE',
        [userId],
      );
      if (!userRes.rows[0]?.age_verified_18_plus) {
        throw new ForbiddenException({
          code: 'AGE_ELIGIBILITY_REQUIRED',
          message: 'Confirm 18+ eligibility in Privacy & Account before redeeming vouchers.',
        });
      }

      // 4. Lock offer row & verify inventory + campaign budget
      const offerRes = await client.query(
        `SELECT o.*, p.name AS place_name
         FROM offers o
         LEFT JOIN places p ON p.id = o.place_id
         WHERE o.id = $1
         FOR UPDATE OF o`,
        [input.offerId],
      );
      const offer = offerRes.rows[0];
      if (!offer) {
        throw new NotFoundException({ code: 'OFFER_NOT_FOUND', message: 'Offer not found.' });
      }
      if (offer.status !== 'active' || (offer.expires_at as Date).getTime() <= Date.now()) {
        throw new BadRequestException({ code: 'OFFER_UNAVAILABLE', message: 'Offer is no longer active.' });
      }
      const costPoints = Number(offer.cost_points);
      if (Number(offer.inventory_remaining) <= 0) {
        throw new ConflictException({ code: 'OUT_OF_INVENTORY', message: 'Offer inventory is exhausted.' });
      }
      if (Number(offer.budget_spent_points) + costPoints > Number(offer.budget_max_points)) {
        throw new ConflictException({
          code: 'OFFER_BUDGET_EXHAUSTED',
          message: 'Campaign budget for this offer is exhausted.',
        });
      }

      // 5. Verify available balance atomically
      const balRes = await client.query<{ available: number }>(
        `SELECT COALESCE(SUM(amount), 0)::int AS available
         FROM points_ledger WHERE user_id = $1 AND state = 'available'`,
        [userId],
      );
      const available = Number(balRes.rows[0]?.available ?? 0);
      if (available < costPoints) {
        throw new BadRequestException({
          code: 'INSUFFICIENT_POINTS',
          message: `Need ${costPoints} available points (current balance: ${available}).`,
        });
      }

      // 6. Debit points & reserve inventory/budget
      const shouldFail =
        Boolean(input.simulateIssuanceFailure) && this.config.nodeEnv !== 'production';

      const redemptionInsert = await client.query<{ id: string }>(
        `INSERT INTO redemptions (
           user_id, offer_id, cost_points, status, idempotency_key, expires_at
         )
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id`,
        [
          userId,
          offer.id,
          costPoints,
          shouldFail ? 'failed_refunded' : 'issued',
          idempotencyKey,
          offer.expires_at,
        ],
      );
      const redemptionId = redemptionInsert.rows[0].id;

      await client.query(
        `INSERT INTO points_ledger (
           user_id, event_type, amount, state, place_id, redemption_id, idempotency_key, note
         )
         VALUES ($1, 'redemption_debit', $2, 'available', $3, $4, $5, $6)`,
        [
          userId,
          -costPoints,
          offer.place_id,
          redemptionId,
          `redemption_debit:${redemptionId}`,
          `Redeemed: ${offer.title}`,
        ],
      );

      if (shouldFail) {
        // Atomic single refund entry on voucher issuance failure (FR-07)
        await client.query(
          `INSERT INTO points_ledger (
             user_id, event_type, amount, state, place_id, redemption_id, idempotency_key, note
           )
           VALUES ($1, 'redemption_refund', $2, 'available', $3, $4, $5, $6)`,
          [
            userId,
            costPoints,
            offer.place_id,
            redemptionId,
            `redemption_refund:${redemptionId}`,
            `Auto-refund after failed voucher issuance: ${offer.title}`,
          ],
        );
        await client.query(
          `UPDATE redemptions SET failure_reason = 'PARTNER_ISSUANCE_FAILED' WHERE id = $1`,
          [redemptionId],
        );
        await this.audit.record(
          {
            actorUserId: userId,
            actorRole: role,
            action: 'redemption.failed_refunded',
            targetType: 'redemption',
            targetId: redemptionId,
            reason: 'Partner voucher issuance failed; points refunded once.',
            metadata: { offerId: offer.id, costPoints },
          },
          client,
        );
        const failedRow = await client.query(
          `SELECT r.*, o.title AS offer_title, p.name AS place_name
           FROM redemptions r JOIN offers o ON o.id = r.offer_id LEFT JOIN places p ON p.id = o.place_id
           WHERE r.id = $1`,
          [redemptionId],
        );
        return this.mapRedemption(failedRow.rows[0]);
      }

      // Issue unique voucher code & store hash + encrypted copy
      const code = generateVoucherCode();
      const codeHash = sha256Hex(code);
      const codeEnc = encryptAesGcm(code, this.config.rawProofEncryptionKey);
      const codeLast4 = code.slice(-4);

      await client.query(
        `UPDATE redemptions SET code_hash = $2, code_enc = $3, code_last4 = $4 WHERE id = $1`,
        [redemptionId, codeHash, codeEnc, codeLast4],
      );

      const nextRemaining = Number(offer.inventory_remaining) - 1;
      await client.query(
        `UPDATE offers
         SET inventory_remaining = $2,
             budget_spent_points = budget_spent_points + $3,
             status = CASE WHEN $2 = 0 THEN 'exhausted' ELSE status END,
             updated_at = NOW()
         WHERE id = $1`,
        [offer.id, nextRemaining, costPoints],
      );

      if (nextRemaining === 0 && offer.place_id) {
        await this.syncPlaceActiveOfferFlag(client, offer.place_id);
      }

      await this.audit.record(
        {
          actorUserId: userId,
          actorRole: role,
          action: 'redemption.issued',
          targetType: 'redemption',
          targetId: redemptionId,
          metadata: { offerId: offer.id, costPoints },
        },
        client,
      );

      const issuedRow = await client.query(
        `SELECT r.*, o.title AS offer_title, p.name AS place_name
         FROM redemptions r JOIN offers o ON o.id = r.offer_id LEFT JOIN places p ON p.id = o.place_id
         WHERE r.id = $1`,
        [redemptionId],
      );
      return this.mapRedemption(issuedRow.rows[0]);
    });

    return result;
  }

  async syncPlaceActiveOfferFlag(client: PoolClient, placeId: string): Promise<void> {
    await client.query(
      `UPDATE places p
       SET has_active_offer = EXISTS(
         SELECT 1 FROM offers o
         WHERE o.place_id = $1 AND o.status = 'active' AND o.expires_at > NOW() AND o.inventory_remaining > 0
       )
       WHERE p.id = $1`,
      [placeId],
    );
  }

  async getReconciliation() {
    const [controls, ledgerAgg, userSumAgg, offerCheck, starParity] = await Promise.all([
      this.getControls(),
      this.db.query<{
        ledger_total: number;
        total_pending: number;
        total_available: number;
        total_issued_rewards: number;
        total_reversed: number;
        total_debits: number;
        total_refunds: number;
      }>(`
        SELECT
          COALESCE(SUM(amount), 0)::int AS ledger_total,
          COALESCE(SUM(amount) FILTER (WHERE state = 'pending'), 0)::int AS total_pending,
          COALESCE(SUM(amount) FILTER (WHERE state = 'available'), 0)::int AS total_available,
          COALESCE(SUM(amount) FILTER (WHERE event_type IN ('review_pending', 'photo_bonus_pending')), 0)::int AS total_issued_rewards,
          COALESCE(ABS(SUM(amount) FILTER (WHERE event_type IN ('review_reversed', 'photo_bonus_reversed'))), 0)::int AS total_reversed,
          COALESCE(ABS(SUM(amount) FILTER (WHERE event_type = 'redemption_debit')), 0)::int AS total_debits,
          COALESCE(SUM(amount) FILTER (WHERE event_type = 'redemption_refund'), 0)::int AS total_refunds
        FROM points_ledger
      `),
      this.db.query<{ user_balances_sum: number }>(`
        SELECT COALESCE(SUM(bal), 0)::int AS user_balances_sum
        FROM (SELECT user_id, SUM(amount) AS bal FROM points_ledger GROUP BY user_id) t
      `),
      this.db.query<{ id: string; title: string; budget_spent_points: number; actual_redeemed_points: number }>(`
        SELECT o.id, o.title, o.budget_spent_points,
               COALESCE(SUM(r.cost_points) FILTER (WHERE r.status IN ('issued', 'redeemed', 'expired')), 0)::int AS actual_redeemed_points
        FROM offers o
        LEFT JOIN redemptions r ON r.offer_id = o.id
        GROUP BY o.id
      `),
      this.db.query<{ stars: number; review_count: number; rewarded_count: number; avg_points: string }>(`
        SELECT r.stars,
               COUNT(*)::int AS review_count,
               COUNT(*) FILTER (WHERE EXISTS (
                 SELECT 1 FROM points_ledger l WHERE l.review_id = r.id AND l.event_type = 'review_pending'
               ))::int AS rewarded_count,
               COALESCE(ROUND(AVG(l.amount), 2), 0)::text AS avg_points
        FROM reviews r
        LEFT JOIN points_ledger l ON l.review_id = r.id AND l.event_type = 'review_pending'
        WHERE r.status = 'published'
        GROUP BY r.stars
        ORDER BY r.stars ASC
      `),
    ]);

    const agg = ledgerAgg.rows[0];
    const discrepancies: string[] = [];

    const expectedTotal = Number(agg.total_pending) + Number(agg.total_available);
    if (Number(agg.ledger_total) !== expectedTotal) {
      discrepancies.push(`Ledger state mismatch: ${agg.ledger_total} != ${expectedTotal}`);
    }
    if (Number(agg.ledger_total) !== Number(userSumAgg.rows[0].user_balances_sum)) {
      discrepancies.push('Sum of per-user balances does not match total ledger.');
    }
    for (const o of offerCheck.rows) {
      if (Number(o.budget_spent_points) !== Number(o.actual_redeemed_points)) {
        discrepancies.push(
          `Offer "${o.title}" budget mismatch: spent=${o.budget_spent_points} vs redemptions=${o.actual_redeemed_points}`,
        );
      }
    }

    const netRewards = Number(agg.total_issued_rewards) - Number(agg.total_reversed);
    const faceValueInr = Number((netRewards * controls.pointValueInr).toFixed(2));
    return {
      balanced: discrepancies.length === 0,
      discrepancies,
      ledger: {
        totalPoints: Number(agg.ledger_total),
        pendingPoints: Number(agg.total_pending),
        availablePoints: Number(agg.total_available),
        issuedRewardPoints: Number(agg.total_issued_rewards),
        reversedPoints: Number(agg.total_reversed),
        redemptionDebits: Number(agg.total_debits),
        redemptionRefunds: Number(agg.total_refunds),
      },
      unitEconomics: {
        pointValueInr: controls.pointValueInr,
        globalBudgetMaxPoints: controls.globalBudgetMaxPoints,
        globalBudgetAllocatedPoints: controls.globalBudgetAllocatedPoints,
        faceValueExposureInr: faceValueInr,
        estimatedCostAt40PctRedemptionInr: Number((faceValueInr * 0.4).toFixed(2)),
        estimatedCostAt100PctRedemptionInr: faceValueInr,
      },
      starRatingParity: starParity.rows,
    };
  }
}
