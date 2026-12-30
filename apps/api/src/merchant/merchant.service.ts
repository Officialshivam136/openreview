import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  CreateClaimInput,
  CreateOfferInput,
  DecideClaimInput,
  MerchantClaimSummary,
  MerchantInsights,
  MerchantReplyInput,
  OfferSummary,
  UpdateOfferInput,
} from '@openreview/shared';
import { DatabaseService } from '../db/database.service';
import { AuditService } from '../audit/audit.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { RewardsService } from '../rewards/rewards.service';
import { sha256Hex } from '../common/crypto.util';
import type { AuthUser } from '../common/auth.types';

@Injectable()
export class MerchantService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly analytics: AnalyticsService,
    private readonly rewards: RewardsService,
  ) {}

  private async ensureApprovedOwner(userId: string, role: string, placeId: string): Promise<void> {
    if (role === 'admin') return;
    const res = await this.db.query(
      `SELECT 1 FROM place_claims
       WHERE place_id = $1 AND merchant_user_id = $2 AND status = 'approved' LIMIT 1`,
      [placeId, userId],
    );
    if (!res.rowCount) {
      throw new ForbiddenException({
        code: 'VENUE_NOT_APPROVED',
        message: 'You must hold an approved claim for this venue to manage it.',
      });
    }
  }

  async submitClaim(placeId: string, user: AuthUser, input: CreateClaimInput): Promise<MerchantClaimSummary> {
    const placeRes = await this.db.query<{ id: string; name: string; slug: string; status: string }>(
      'SELECT id, name, slug, status FROM places WHERE id = $1',
      [placeId],
    );
    const place = placeRes.rows[0];
    if (!place || place.status !== 'active') {
      throw new NotFoundException({ code: 'PLACE_NOT_FOUND', message: 'Active place not found.' });
    }

    const dup = await this.db.query(
      `SELECT id FROM place_claims
       WHERE place_id = $1 AND merchant_user_id = $2 AND status IN ('pending', 'approved')`,
      [placeId, user.id],
    );
    if (dup.rowCount && dup.rowCount > 0) {
      throw new ConflictException({
        code: 'CLAIM_EXISTS',
        message: 'You already have a pending or approved claim for this venue.',
      });
    }

    const res = await this.db.query(
      `INSERT INTO place_claims (place_id, merchant_user_id, business_name, contact_phone, evidence_note)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [placeId, user.id, input.businessName, input.contactPhone ?? null, input.evidenceNote],
    );

    await this.audit.record({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'merchant.claim_submitted',
      targetType: 'place_claim',
      targetId: res.rows[0].id,
      metadata: { placeId, businessName: input.businessName },
    });

    const r = res.rows[0];
    return {
      id: r.id,
      placeId: r.place_id,
      placeName: place.name,
      placeSlug: place.slug,
      businessName: r.business_name,
      contactPhone: r.contact_phone,
      evidenceNote: r.evidence_note,
      status: r.status,
      decisionReason: r.decision_reason,
      createdAt: (r.created_at as Date).toISOString(),
    };
  }

  async listMyClaims(userId: string): Promise<MerchantClaimSummary[]> {
    const res = await this.db.query(
      `SELECT c.*, p.name AS place_name, p.slug AS place_slug
       FROM place_claims c
       JOIN places p ON p.id = c.place_id
       WHERE c.merchant_user_id = $1
       ORDER BY c.created_at DESC`,
      [userId],
    );
    return res.rows.map((r) => ({
      id: r.id,
      placeId: r.place_id,
      placeName: r.place_name,
      placeSlug: r.place_slug,
      businessName: r.business_name,
      contactPhone: r.contact_phone,
      evidenceNote: r.evidence_note,
      status: r.status,
      decisionReason: r.decision_reason,
      createdAt: (r.created_at as Date).toISOString(),
    }));
  }

  async listAdminClaims() {
    const res = await this.db.query(
      `SELECT c.*, p.name AS place_name, p.slug AS place_slug, u.email AS merchant_email, u.display_name AS merchant_name
       FROM place_claims c
       JOIN places p ON p.id = c.place_id
       JOIN users u ON u.id = c.merchant_user_id
       ORDER BY CASE WHEN c.status = 'pending' THEN 0 ELSE 1 END, c.created_at ASC
       LIMIT 100`,
    );
    return res.rows;
  }

  async decideClaim(claimId: string, input: DecideClaimInput, admin: AuthUser) {
    return this.db.withTransaction(async (client) => {
      const nextStatus = input.decision === 'approve' ? 'approved' : 'rejected';
      const res = await client.query<{ id: string; merchant_user_id: string; place_id: string }>(
        `UPDATE place_claims
         SET status = $2, decision_reason = $3, decided_by = $4, decided_at = NOW()
         WHERE id = $1
         RETURNING id, merchant_user_id, place_id`,
        [claimId, nextStatus, input.reason, admin.id],
      );
      if (!res.rows[0]) {
        throw new NotFoundException({ code: 'CLAIM_NOT_FOUND', message: 'Claim not found.' });
      }
      if (nextStatus === 'approved') {
        // Ensure consumer-upgraded owners gain merchant role without downgrading admins/moderators.
        await client.query(
          `UPDATE users SET role = 'merchant', updated_at = NOW()
           WHERE id = $1 AND role = 'consumer'`,
          [res.rows[0].merchant_user_id],
        );
      }
      await this.audit.record(
        {
          actorUserId: admin.id,
          actorRole: admin.role,
          action: `merchant.claim_${nextStatus}`,
          targetType: 'place_claim',
          targetId: claimId,
          reason: input.reason,
          metadata: { placeId: res.rows[0].place_id },
        },
        client,
      );
      return { id: claimId, status: nextStatus };
    });
  }

  async listApprovedPlaces(user: AuthUser) {
    const res = await this.db.query(
      user.role === 'admin'
        ? `SELECT id, slug, name, category, locality, address, avg_rating, review_count, verified_review_count
           FROM places WHERE status = 'active' ORDER BY name ASC LIMIT 100`
        : `SELECT p.id, p.slug, p.name, p.category, p.locality, p.address, p.avg_rating, p.review_count, p.verified_review_count
           FROM place_claims c
           JOIN places p ON p.id = c.place_id
           WHERE c.merchant_user_id = $1 AND c.status = 'approved' AND p.status = 'active'
           ORDER BY p.name ASC`,
      user.role === 'admin' ? [] : [user.id],
    );
    return res.rows;
  }

  async listMerchantReviews(user: AuthUser) {
    const res = await this.db.query(
      `SELECT r.id, r.place_id, p.name AS place_name, p.slug AS place_slug,
              u.display_name AS author_display_name, r.stars, r.text,
              r.verification_label, r.disclosure_type, r.created_at::date::text AS published_date,
              rr.body AS reply_body, rr.updated_at::date::text AS reply_updated_date
       FROM reviews r
       JOIN places p ON p.id = r.place_id
       JOIN users u ON u.id = r.user_id
       LEFT JOIN review_replies rr ON rr.review_id = r.id
       WHERE r.status = 'published'
         AND (
           $2 = 'admin'
           OR EXISTS (
             SELECT 1 FROM place_claims c
             WHERE c.place_id = r.place_id AND c.merchant_user_id = $1 AND c.status = 'approved'
           )
         )
       ORDER BY r.created_at DESC
       LIMIT 100`,
      [user.id, user.role],
    );
    return res.rows;
  }

  async replyToReview(reviewId: string, user: AuthUser, input: MerchantReplyInput) {
    const revRes = await this.db.query<{ id: string; place_id: string; status: string }>(
      'SELECT id, place_id, status FROM reviews WHERE id = $1',
      [reviewId],
    );
    const rev = revRes.rows[0];
    if (!rev || rev.status !== 'published') {
      throw new NotFoundException({ code: 'REVIEW_NOT_FOUND', message: 'Published review not found.' });
    }
    await this.ensureApprovedOwner(user.id, user.role, rev.place_id);

    const upserted = await this.db.query(
      `INSERT INTO review_replies (review_id, place_id, merchant_user_id, body, updated_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (review_id) DO UPDATE
         SET body = EXCLUDED.body, merchant_user_id = EXCLUDED.merchant_user_id, updated_at = NOW()
       RETURNING id, review_id, body, updated_at::date::text AS updated_date`,
      [reviewId, rev.place_id, user.id, input.body],
    );

    await this.audit.record({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'merchant.review_replied',
      targetType: 'review',
      targetId: reviewId,
      metadata: { placeId: rev.place_id },
    });

    return upserted.rows[0];
  }

  async listMerchantOffers(user: AuthUser): Promise<OfferSummary[]> {
    const res = await this.db.query(
      `SELECT o.*, p.name AS place_name, p.slug AS place_slug
       FROM offers o
       LEFT JOIN places p ON p.id = o.place_id
       WHERE $2 = 'admin' OR o.merchant_user_id = $1
       ORDER BY o.created_at DESC`,
      [user.id, user.role],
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

  async createOffer(user: AuthUser, input: CreateOfferInput) {
    await this.ensureApprovedOwner(user.id, user.role, input.placeId);
    const budgetMaxPoints = input.budgetMaxPoints ?? input.inventoryTotal * input.costPoints;
    if (budgetMaxPoints < input.costPoints) {
      throw new BadRequestException({
        code: 'INVALID_BUDGET',
        message: 'Campaign budget must cover at least one redemption.',
      });
    }

    return this.db.withTransaction(async (client) => {
      const inserted = await client.query(
        `INSERT INTO offers (
           merchant_user_id, place_id, title, description, terms, funding_source,
           cost_points, face_value_inr, inventory_total, inventory_remaining,
           budget_max_points, expires_at
         )
         VALUES ($1, $2, $3, $4, $5, 'merchant_funded', $6, $7, $8, $8, $9, $10)
         RETURNING *`,
        [
          user.id,
          input.placeId,
          input.title,
          input.description,
          input.terms,
          input.costPoints,
          input.faceValueInr,
          input.inventoryTotal,
          budgetMaxPoints,
          input.expiresAt,
        ],
      );
      await this.rewards.syncPlaceActiveOfferFlag(client, input.placeId);
      await this.audit.record(
        {
          actorUserId: user.id,
          actorRole: user.role,
          action: 'merchant.offer_created',
          targetType: 'offer',
          targetId: inserted.rows[0].id,
          metadata: { placeId: input.placeId, costPoints: input.costPoints, inventoryTotal: input.inventoryTotal },
        },
        client,
      );
      return inserted.rows[0];
    });
  }

  async updateOffer(offerId: string, user: AuthUser, input: UpdateOfferInput) {
    return this.db.withTransaction(async (client) => {
      const existingRes = await client.query('SELECT * FROM offers WHERE id = $1 FOR UPDATE', [offerId]);
      const existing = existingRes.rows[0];
      if (!existing) {
        throw new NotFoundException({ code: 'OFFER_NOT_FOUND', message: 'Offer not found.' });
      }
      if (user.role !== 'admin' && existing.merchant_user_id !== user.id) {
        throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You do not own this offer.' });
      }
      const updated = await client.query(
        `UPDATE offers
         SET title = COALESCE($2, title),
             description = COALESCE($3, description),
             terms = COALESCE($4, terms),
             status = COALESCE($5, status),
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [
          offerId,
          input.title ?? null,
          input.description ?? null,
          input.terms ?? null,
          input.status ?? null,
        ],
      );
      if (existing.place_id) {
        await this.rewards.syncPlaceActiveOfferFlag(client, existing.place_id);
      }
      await this.audit.record(
        {
          actorUserId: user.id,
          actorRole: user.role,
          action: 'merchant.offer_updated',
          targetType: 'offer',
          targetId: offerId,
          metadata: { ...input },
        },
        client,
      );
      return updated.rows[0];
    });
  }

  async validateRedemption(
    user: AuthUser,
    opts: { redemptionId?: string; rawCode?: string },
  ) {
    const codeHash = opts.rawCode ? sha256Hex(opts.rawCode.trim().toUpperCase()) : null;

    const result = await this.db.withTransaction(async (client) => {
      const res = await client.query(
        opts.redemptionId
          ? `SELECT r.*, o.merchant_user_id, o.place_id, o.title AS offer_title
             FROM redemptions r JOIN offers o ON o.id = r.offer_id
             WHERE r.id = $1 FOR UPDATE OF r`
          : `SELECT r.*, o.merchant_user_id, o.place_id, o.title AS offer_title
             FROM redemptions r JOIN offers o ON o.id = r.offer_id
             WHERE r.code_hash = $1 FOR UPDATE OF r`,
        [opts.redemptionId ?? codeHash],
      );
      const red = res.rows[0];
      if (!red) {
        throw new NotFoundException({ code: 'VOUCHER_NOT_FOUND', message: 'Voucher not found.' });
      }
      if (user.role !== 'admin' && red.merchant_user_id !== user.id) {
        throw new ForbiddenException({
          code: 'FORBIDDEN',
          message: 'This voucher belongs to another merchant.',
        });
      }
      if (red.status === 'redeemed') {
        throw new ConflictException({
          code: 'VOUCHER_ALREADY_USED',
          message: 'This voucher has already been redeemed.',
        });
      }
      if (red.status !== 'issued') {
        throw new BadRequestException({
          code: 'VOUCHER_INVALID_STATE',
          message: `Voucher cannot be validated (state: ${red.status}).`,
        });
      }
      if ((red.expires_at as Date).getTime() <= Date.now()) {
        await client.query(`UPDATE redemptions SET status = 'expired' WHERE id = $1`, [red.id]);
        throw new BadRequestException({ code: 'VOUCHER_EXPIRED', message: 'Voucher has expired.' });
      }

      const updated = await client.query(
        `UPDATE redemptions
         SET status = 'redeemed', validated_at = NOW(), validated_by = $2
         WHERE id = $1
         RETURNING id, offer_id, status, cost_points, code_last4, validated_at`,
        [red.id, user.id],
      );
      await this.audit.record(
        {
          actorUserId: user.id,
          actorRole: user.role,
          action: 'merchant.voucher_validated',
          targetType: 'redemption',
          targetId: red.id,
          metadata: { offerId: red.offer_id, offerTitle: red.offer_title },
        },
        client,
      );
      return { ...updated.rows[0], offerTitle: red.offer_title, placeId: red.place_id };
    });

    await this.analytics
      .track(
        {
          eventName: 'offer_redeemed',
          placeId: result.placeId ?? undefined,
          metadata: { costPoints: Number(result.cost_points) },
        },
        user.id,
      )
      .catch(() => {});

    return result;
  }

  async getInsights(user: AuthUser): Promise<MerchantInsights> {
    const [placesRes, revAgg, distRes, offersRes] = await Promise.all([
      this.db.query<{ count: number }>(
        user.role === 'admin'
          ? `SELECT COUNT(*)::int AS count FROM places WHERE status = 'active'`
          : `SELECT COUNT(*)::int AS count FROM place_claims WHERE merchant_user_id = $1 AND status = 'approved'`,
        user.role === 'admin' ? [] : [user.id],
      ),
      this.db.query<{
        total: number;
        verified: number;
        recent_30d: number;
        avg_rating: string | null;
      }>(
        `SELECT
           COUNT(*)::int AS total,
           COUNT(*) FILTER (WHERE r.verification_label IN ('verified_recent', 'verified'))::int AS verified,
           COUNT(*) FILTER (WHERE r.created_at > NOW() - INTERVAL '30 days')::int AS recent_30d,
           ROUND(AVG(r.stars)::numeric, 2)::text AS avg_rating
         FROM reviews r
         WHERE r.status = 'published'
           AND (
             $2 = 'admin'
             OR EXISTS (
               SELECT 1 FROM place_claims c
               WHERE c.place_id = r.place_id AND c.merchant_user_id = $1 AND c.status = 'approved'
             )
           )`,
        [user.id, user.role],
      ),
      this.db.query<{ stars: number; count: number }>(
        `SELECT r.stars, COUNT(*)::int AS count
         FROM reviews r
         WHERE r.status = 'published'
           AND (
             $2 = 'admin'
             OR EXISTS (
               SELECT 1 FROM place_claims c
               WHERE c.place_id = r.place_id AND c.merchant_user_id = $1 AND c.status = 'approved'
             )
           )
         GROUP BY r.stars`,
        [user.id, user.role],
      ),
      this.db.query<{ active_offers: number; issued: number; redeemed: number }>(
        `SELECT
           COUNT(DISTINCT o.id) FILTER (WHERE o.status = 'active')::int AS active_offers,
           COUNT(r.id) FILTER (WHERE r.status IN ('issued', 'redeemed'))::int AS issued,
           COUNT(r.id) FILTER (WHERE r.status = 'redeemed')::int AS redeemed
         FROM offers o
         LEFT JOIN redemptions r ON r.offer_id = o.id
         WHERE $2 = 'admin' OR o.merchant_user_id = $1`,
        [user.id, user.role],
      ),
    ]);

    const ratingDistribution: Record<'1' | '2' | '3' | '4' | '5', number> = {
      '1': 0,
      '2': 0,
      '3': 0,
      '4': 0,
      '5': 0,
    };
    for (const row of distRes.rows) {
      ratingDistribution[String(row.stars) as '1' | '2' | '3' | '4' | '5'] = Number(row.count);
    }

    const r = revAgg.rows[0];
    const o = offersRes.rows[0];
    return {
      approvedPlacesCount: Number(placesRes.rows[0]?.count ?? 0),
      totalPublishedReviews: Number(r?.total ?? 0),
      verifiedReviewsCount: Number(r?.verified ?? 0),
      recent30DaysReviews: Number(r?.recent_30d ?? 0),
      avgRating: r?.avg_rating ? Number(r.avg_rating) : null,
      ratingDistribution,
      activeOffersCount: Number(o?.active_offers ?? 0),
      vouchersIssued: Number(o?.issued ?? 0),
      vouchersRedeemed: Number(o?.redeemed ?? 0),
    };
  }
}
