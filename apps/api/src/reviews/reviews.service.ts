import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import type {
  CategoryRatings,
  CreateReviewInput,
  MyReviewSummary,
  PaginatedResult,
  PublicReview,
  ReviewDraft,
  UpdateReviewInput,
  UpsertDraftInput,
} from '@openreview/shared';
import { APP_CONFIG, type AppConfig } from '../config/env';
import { DatabaseService } from '../db/database.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { AuditService } from '../audit/audit.service';
import { MediaService } from '../media/media.service';
import { RewardsService } from '../rewards/rewards.service';
import { FraudService } from '../fraud/fraud.service';
import { sha256Hex } from '../common/crypto.util';

interface ReviewRow {
  id: string;
  user_id: string;
  place_id: string;
  place_name?: string;
  place_slug?: string;
  author_display_name: string;
  visit_id: string | null;
  stars: number;
  category_ratings: CategoryRatings | null;
  text: string;
  visit_date: Date | string | null;
  verification_label: PublicReview['verificationLabel'];
  disclosure_type: PublicReview['disclosureType'];
  disclosure_note: string | null;
  incentive_status: string;
  status: MyReviewSummary['status'];
  moderation_reason: string | null;
  is_edited: boolean;
  edit_count: number;
  risk_flags: string[];
  created_at: Date;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeTextForHash(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, ' ').trim();
}

function toDateOnlyString(val: Date | string | null): string | null {
  if (!val) return null;
  if (typeof val === 'string') return val.slice(0, 10);
  return val.toISOString().slice(0, 10);
}

export async function recalculatePlaceAggregates(
  client: PoolClient,
  placeId: string,
): Promise<void> {
  await client.query(
    `UPDATE places p
     SET
       avg_rating = stats.avg_rating,
       review_count = stats.review_count,
       verified_review_count = stats.verified_review_count,
       recent_review_count = stats.recent_review_count,
       updated_at = NOW()
     FROM (
       SELECT
         ROUND(AVG(stars)::numeric, 2) AS avg_rating,
         COUNT(*)::int AS review_count,
         COUNT(*) FILTER (WHERE verification_label IN ('verified_recent', 'verified'))::int AS verified_review_count,
         COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '30 days')::int AS recent_review_count
       FROM reviews
       WHERE place_id = $1 AND status = 'published'
     ) AS stats
     WHERE p.id = $1`,
    [placeId],
  );
}

@Injectable()
export class ReviewsService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: DatabaseService,
    private readonly analytics: AnalyticsService,
    private readonly audit: AuditService,
    private readonly mediaService: MediaService,
    private readonly rewardsService: RewardsService,
    private readonly fraudService: FraudService,
  ) {}

  private async hydrateReviewsMedia(reviewIds: string[], includePendingForOwner = false) {
    if (reviewIds.length === 0) return new Map<string, PublicReview['media']>();
    const mediaRes = await this.db.query(
      includePendingForOwner
        ? `SELECT * FROM review_media WHERE review_id = ANY($1::uuid[]) AND moderation_status <> 'rejected' ORDER BY created_at ASC`
        : `SELECT * FROM review_media WHERE review_id = ANY($1::uuid[]) AND moderation_status = 'approved' ORDER BY created_at ASC`,
      [reviewIds],
    );
    const hydrated = await this.mediaService.hydratePublicMedia(mediaRes.rows as never[]);
    const byReview = new Map<string, PublicReview['media']>();
    mediaRes.rows.forEach((row, idx) => {
      const rid = String(row.review_id);
      const list = byReview.get(rid) ?? [];
      list.push(hydrated[idx]);
      byReview.set(rid, list);
    });
    return byReview;
  }

  async listDrafts(userId: string): Promise<ReviewDraft[]> {
    const res = await this.db.query(
      `SELECT id, place_id, stars, category_ratings, text, visit_date, visit_id,
              disclosure_type, disclosure_note, updated_at
       FROM review_drafts
       WHERE user_id = $1
       ORDER BY updated_at DESC`,
      [userId],
    );
    return res.rows.map((r) => ({
      id: r.id,
      placeId: r.place_id,
      stars: r.stars,
      categoryRatings: r.category_ratings,
      text: r.text,
      visitDate: toDateOnlyString(r.visit_date),
      visitId: r.visit_id,
      disclosureType: r.disclosure_type,
      disclosureNote: r.disclosure_note,
      updatedAt: (r.updated_at as Date).toISOString(),
    }));
  }

  async upsertDraft(userId: string, placeId: string, input: UpsertDraftInput): Promise<ReviewDraft> {
    const placeRes = await this.db.query('SELECT id FROM places WHERE id = $1 AND status = $2', [
      placeId,
      'active',
    ]);
    if (!placeRes.rowCount) {
      throw new NotFoundException({ code: 'PLACE_NOT_FOUND', message: 'Active place not found.' });
    }
    const res = await this.db.query(
      `INSERT INTO review_drafts (
         user_id, place_id, stars, category_ratings, text, visit_date, visit_id,
         disclosure_type, disclosure_note, updated_at
       )
       VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9, NOW())
       ON CONFLICT (user_id, place_id) DO UPDATE
         SET stars = EXCLUDED.stars,
             category_ratings = EXCLUDED.category_ratings,
             text = EXCLUDED.text,
             visit_date = EXCLUDED.visit_date,
             visit_id = EXCLUDED.visit_id,
             disclosure_type = EXCLUDED.disclosure_type,
             disclosure_note = EXCLUDED.disclosure_note,
             updated_at = NOW()
       RETURNING id, place_id, stars, category_ratings, text, visit_date, visit_id,
                 disclosure_type, disclosure_note, updated_at`,
      [
        userId,
        placeId,
        input.stars ?? null,
        input.categoryRatings ? JSON.stringify(input.categoryRatings) : null,
        input.text ?? '',
        input.visitDate ?? null,
        input.visitId ?? null,
        input.disclosureType ?? 'none',
        input.disclosureNote ?? null,
      ],
    );
    const r = res.rows[0];
    return {
      id: r.id,
      placeId: r.place_id,
      stars: r.stars,
      categoryRatings: r.category_ratings,
      text: r.text,
      visitDate: toDateOnlyString(r.visit_date),
      visitId: r.visit_id,
      disclosureType: r.disclosure_type,
      disclosureNote: r.disclosure_note,
      updatedAt: (r.updated_at as Date).toISOString(),
    };
  }

  async deleteDraft(userId: string, placeId: string): Promise<{ ok: true }> {
    await this.db.query('DELETE FROM review_drafts WHERE user_id = $1 AND place_id = $2', [
      userId,
      placeId,
    ]);
    return { ok: true };
  }

  async createReview(userId: string, role: string, input: CreateReviewInput): Promise<MyReviewSummary> {
    const textHash = sha256Hex(normalizeTextForHash(input.text));

    const created = await this.db.withTransaction(async (client) => {
      const placeRes = await client.query<{
        id: string;
        name: string;
        slug: string;
        locality: string;
        category: string;
        status: string;
      }>('SELECT id, name, slug, locality, category, status FROM places WHERE id = $1', [
        input.placeId,
      ]);
      const place = placeRes.rows[0];
      if (!place || place.status !== 'active') {
        throw new NotFoundException({ code: 'PLACE_NOT_FOUND', message: 'Active place not found.' });
      }

      const activeDup = await client.query(
        `SELECT id FROM reviews WHERE user_id = $1 AND place_id = $2 AND status NOT IN ('removed', 'deleted')`,
        [userId, input.placeId],
      );
      if (activeDup.rowCount && activeDup.rowCount > 0) {
        throw new ConflictException({
          code: 'DUPLICATE_ACTIVE_REVIEW',
          message: 'You already have an active review for this place. Edit it instead.',
        });
      }

      // Determine verification label from visitId (never trusting client claims!)
      let verificationLabel: PublicReview['verificationLabel'] = 'unverified';
      let boundVisitId: string | null = null;
      let defaultVisitDate: string | null = input.visitDate ?? null;

      if (input.visitId) {
        const visitRes = await client.query<{
          id: string;
          status: string;
          verified_at: Date | null;
          expires_at: Date | null;
          created_at: Date;
        }>(
          `SELECT id, status, verified_at, expires_at, created_at
           FROM visits
           WHERE id = $1 AND user_id = $2 AND place_id = $3`,
          [input.visitId, userId, input.placeId],
        );
        const visit = visitRes.rows[0];
        if (!visit) {
          throw new BadRequestException({
            code: 'INVALID_VISIT',
            message: 'Visit verification record was not found for this user and place.',
          });
        }
        boundVisitId = visit.id;
        if (visit.status === 'verified' && visit.verified_at) {
          const expired = visit.expires_at && visit.expires_at.getTime() < Date.now();
          if (expired) {
            throw new BadRequestException({
              code: 'VISIT_TOKEN_EXPIRED',
              message: 'This visit verification token has expired (valid 7 days). Submit without verification or verify a new visit.',
            });
          }
          const minutesSince = (Date.now() - visit.verified_at.getTime()) / 60_000;
          verificationLabel =
            minutesSince <= this.config.pilot.recentPostWindowMin ? 'verified_recent' : 'verified';
          if (!defaultVisitDate) {
            defaultVisitDate = visit.verified_at.toISOString().slice(0, 10);
          }
        } else if (visit.status === 'pending_manual_review') {
          verificationLabel = 'pending_verification';
          if (!defaultVisitDate) {
            defaultVisitDate = visit.created_at.toISOString().slice(0, 10);
          }
        }
      }

      // Check duplicate review text across other users (routes suspicious copies to moderation)
      const riskFlags: string[] = [];
      const dupTextRes = await client.query(
        `SELECT id FROM reviews
         WHERE text_hash = $1 AND user_id <> $2 AND status NOT IN ('removed', 'deleted')
         LIMIT 1`,
        [textHash, userId],
      );
      if (dupTextRes.rowCount && dupTextRes.rowCount > 0) {
        riskFlags.push('duplicate_text');
      }

      // Validate mediaIds belong to user & place
      if (input.mediaIds.length > 0) {
        const mediaCheck = await client.query<{ id: string; moderation_status: string; duplicate_warning: boolean }>(
          `SELECT id, moderation_status, duplicate_warning
           FROM review_media
           WHERE id = ANY($1::uuid[]) AND user_id = $2 AND place_id = $3`,
          [input.mediaIds, userId, input.placeId],
        );
        if (mediaCheck.rowCount !== input.mediaIds.length) {
          throw new BadRequestException({
            code: 'INVALID_MEDIA',
            message: 'One or more attached photos were not found for this user and place.',
          });
        }
        if (mediaCheck.rows.some((m) => m.duplicate_warning)) {
          riskFlags.push('duplicate_media');
        }
      }

      // Equal reward eligibility across ALL star ratings (1..5)! Only verification & conflict matter.
      const isConflicted = input.disclosureType !== 'none' || role === 'merchant';
      let incentiveStatus: string;
      if (isConflicted) {
        incentiveStatus = 'ineligible_conflicted';
      } else if (verificationLabel === 'verified_recent' || verificationLabel === 'verified') {
        incentiveStatus = 'eligible_pending_rewards';
      } else if (verificationLabel === 'pending_verification') {
        incentiveStatus = 'pending_check';
      } else {
        incentiveStatus = 'ineligible_unverified';
      }

      const initialStatus: MyReviewSummary['status'] =
        riskFlags.includes('duplicate_text') ? 'pending_review' : 'published';

      const inserted = await client.query<ReviewRow>(
        `INSERT INTO reviews (
           user_id, place_id, visit_id, stars, category_ratings, text, text_hash,
           visit_date, verification_label, disclosure_type, disclosure_note,
           incentive_status, status, risk_flags
         )
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10, $11, $12, $13, $14::text[])
         RETURNING id, user_id, place_id, visit_id, stars, category_ratings, text,
                   visit_date, verification_label, disclosure_type, disclosure_note,
                   incentive_status, status, moderation_reason, is_edited, edit_count,
                   risk_flags, created_at,
                   (SELECT display_name FROM users WHERE id = $1) AS author_display_name`,
        [
          userId,
          input.placeId,
          boundVisitId,
          input.stars,
          input.categoryRatings ? JSON.stringify(input.categoryRatings) : null,
          input.text,
          textHash,
          defaultVisitDate,
          verificationLabel,
          input.disclosureType,
          input.disclosureNote ?? null,
          incentiveStatus,
          initialStatus,
          riskFlags,
        ],
      );
      const row = inserted.rows[0];

      if (input.mediaIds.length > 0) {
        await client.query(
          `UPDATE review_media SET review_id = $1 WHERE id = ANY($2::uuid[]) AND user_id = $3`,
          [row.id, input.mediaIds, userId],
        );
      }

      // Remove saved draft once published
      await client.query('DELETE FROM review_drafts WHERE user_id = $1 AND place_id = $2', [
        userId,
        input.placeId,
      ]);

      await recalculatePlaceAggregates(client, input.placeId);

      // Record fraud alerts for suspicious signals (human review, never silent ban)
      if (riskFlags.includes('duplicate_text')) {
        await this.fraudService.recordAlert(
          {
            alertType: 'duplicate_text',
            severity: 'medium',
            userId,
            placeId: input.placeId,
            targetType: 'review',
            targetId: row.id,
            summary: 'Review text matched an existing active review from another contributor.',
          },
          client,
        );
      }
      if (riskFlags.includes('duplicate_media')) {
        await this.fraudService.recordAlert(
          {
            alertType: 'duplicate_media',
            severity: 'medium',
            userId,
            placeId: input.placeId,
            targetType: 'review',
            targetId: row.id,
            summary: 'Attached photo matched a SHA-256 hash uploaded by another contributor.',
          },
          client,
        );
      }

      // Automatically credit pending points if published & verified & unconflicted (equal for 1-5 stars!)
      if (initialStatus === 'published') {
        const credit = await this.rewardsService.creditPendingForReview(client, row.id);
        if (credit.reason === 'credited_pending') {
          row.incentive_status = 'pending_check';
        } else if (
          ['owner_or_merchant_ineligible', 'conflicted'].includes(credit.reason)
        ) {
          row.incentive_status = 'ineligible_conflicted';
        } else if (
          ['rewards_paused', 'place_cooldown_30d', 'user_cap_reached', 'global_budget_exhausted'].includes(
            credit.reason,
          )
        ) {
          row.incentive_status = 'ineligible_cap';
        }
      }

      await this.audit.record(
        {
          actorUserId: userId,
          actorRole: role,
          action: 'review.submitted',
          targetType: 'review',
          targetId: row.id,
          metadata: {
            placeId: input.placeId,
            stars: input.stars,
            verificationLabel,
            status: initialStatus,
            riskFlags,
          },
        },
        client,
      );

      return { row, place };
    });

    await this.analytics
      .track(
        {
          eventName: 'review_submitted',
          placeId: input.placeId,
          locality: created.place.locality,
          category: created.place.category as 'restaurant' | 'cafe' | 'street_food' | 'attraction',
          metadata: {
            stars: input.stars,
            verificationLabel: created.row.verification_label,
            status: created.row.status,
            hasMedia: input.mediaIds.length > 0,
          },
        },
        userId,
      )
      .catch(() => {});

    const mediaMap = await this.hydrateReviewsMedia([created.row.id], true);
    return {
      id: created.row.id,
      placeId: created.row.place_id,
      placeName: created.place.name,
      placeSlug: created.place.slug,
      authorDisplayName: created.row.author_display_name,
      stars: created.row.stars,
      categoryRatings: created.row.category_ratings,
      text: created.row.text,
      visitDate: toDateOnlyString(created.row.visit_date),
      verificationLabel: created.row.verification_label,
      disclosureType: created.row.disclosure_type,
      disclosureNote: created.row.disclosure_note,
      incentiveStatus: created.row.incentive_status,
      status: created.row.status,
      moderationReason: created.row.moderation_reason,
      riskFlags: created.row.risk_flags ?? [],
      visitId: created.row.visit_id,
      isEdited: created.row.is_edited,
      editCount: created.row.edit_count,
      publishedDate: created.row.created_at.toISOString().slice(0, 10),
      media: mediaMap.get(created.row.id) ?? [],
      isOwnReview: true,
    };
  }

  async updateReview(userId: string, role: string, reviewId: string, input: UpdateReviewInput): Promise<MyReviewSummary> {
    const newHash = sha256Hex(normalizeTextForHash(input.text));

    const updated = await this.db.withTransaction(async (client) => {
      const existingRes = await client.query<ReviewRow & { place_name: string; place_slug: string }>(
        `SELECT r.*, p.name AS place_name, p.slug AS place_slug, u.display_name AS author_display_name
         FROM reviews r
         JOIN places p ON p.id = r.place_id
         JOIN users u ON u.id = r.user_id
         WHERE r.id = $1
         FOR UPDATE`,
        [reviewId],
      );
      const existing = existingRes.rows[0];
      if (!existing) {
        throw new NotFoundException({ code: 'REVIEW_NOT_FOUND', message: 'Review not found.' });
      }
      if (existing.user_id !== userId) {
        throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You can only edit your own reviews.' });
      }
      if (existing.status === 'removed' || existing.status === 'deleted') {
        throw new BadRequestException({ code: 'REVIEW_CLOSED', message: 'Removed reviews cannot be edited.' });
      }

      // Preserve prior snapshot in immutable review_history (FR-05)
      const nextVersion = existing.edit_count + 1;
      await client.query(
        `INSERT INTO review_history (
           review_id, version, stars, category_ratings, text, disclosure_type, disclosure_note
         )
         VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7)`,
        [
          reviewId,
          nextVersion,
          existing.stars,
          existing.category_ratings ? JSON.stringify(existing.category_ratings) : null,
          existing.text,
          existing.disclosure_type,
          existing.disclosure_note,
        ],
      );

      const nextDisclosure = input.disclosureType ?? existing.disclosure_type;
      const nextDisclosureNote =
        input.disclosureNote !== undefined ? input.disclosureNote : existing.disclosure_note;

      // Conflicted edit marks ineligible; otherwise keep original incentive status (edits never earn again!)
      const nextIncentive =
        nextDisclosure !== 'none' ? 'ineligible_conflicted' : existing.incentive_status;

      const updatedRes = await client.query<ReviewRow>(
        `UPDATE reviews
         SET stars = $2,
             category_ratings = $3::jsonb,
             text = $4,
             text_hash = $5,
             disclosure_type = $6,
             disclosure_note = $7,
             incentive_status = $8,
             is_edited = TRUE,
             edit_count = $9,
             updated_at = NOW()
         WHERE id = $1
         RETURNING id, user_id, place_id, visit_id, stars, category_ratings, text,
                   visit_date, verification_label, disclosure_type, disclosure_note,
                   incentive_status, status, moderation_reason, is_edited, edit_count,
                   risk_flags, created_at`,
        [
          reviewId,
          input.stars,
          input.categoryRatings ? JSON.stringify(input.categoryRatings) : null,
          input.text,
          newHash,
          nextDisclosure,
          nextDisclosureNote,
          nextIncentive,
          nextVersion,
        ],
      );

      if (input.mediaIds) {
        if (input.mediaIds.length > 0) {
          const mediaCheck = await client.query(
            `SELECT id FROM review_media WHERE id = ANY($1::uuid[]) AND user_id = $2 AND place_id = $3`,
            [input.mediaIds, userId, existing.place_id],
          );
          if (mediaCheck.rowCount !== input.mediaIds.length) {
            throw new BadRequestException({ code: 'INVALID_MEDIA', message: 'Invalid media IDs.' });
          }
          await client.query(
            `UPDATE review_media SET review_id = $1 WHERE id = ANY($2::uuid[]) AND user_id = $3`,
            [reviewId, input.mediaIds, userId],
          );
        }
      }

      await recalculatePlaceAggregates(client, existing.place_id);

      await this.audit.record(
        {
          actorUserId: userId,
          actorRole: role,
          action: 'review.edited',
          targetType: 'review',
          targetId: reviewId,
          metadata: { version: nextVersion, previousStars: existing.stars, nextStars: input.stars },
        },
        client,
      );

      return {
        row: updatedRes.rows[0],
        placeName: existing.place_name,
        placeSlug: existing.place_slug,
        authorDisplayName: existing.author_display_name,
      };
    });

    const mediaMap = await this.hydrateReviewsMedia([reviewId], true);
    return {
      id: updated.row.id,
      placeId: updated.row.place_id,
      placeName: updated.placeName,
      placeSlug: updated.placeSlug,
      authorDisplayName: updated.authorDisplayName,
      stars: updated.row.stars,
      categoryRatings: updated.row.category_ratings,
      text: updated.row.text,
      visitDate: toDateOnlyString(updated.row.visit_date),
      verificationLabel: updated.row.verification_label,
      disclosureType: updated.row.disclosure_type,
      disclosureNote: updated.row.disclosure_note,
      incentiveStatus: updated.row.incentive_status,
      status: updated.row.status,
      moderationReason: updated.row.moderation_reason,
      riskFlags: updated.row.risk_flags ?? [],
      visitId: updated.row.visit_id,
      isEdited: updated.row.is_edited,
      editCount: updated.row.edit_count,
      publishedDate: updated.row.created_at.toISOString().slice(0, 10),
      media: mediaMap.get(reviewId) ?? [],
      isOwnReview: true,
    };
  }

  async listPlaceReviews(
    idOrSlug: string,
    page = 1,
    limit = 20,
    viewerId?: string,
  ): Promise<PaginatedResult<PublicReview>> {
    const isUuid = UUID_REGEX.test(idOrSlug);
    const placeRes = await this.db.query<{ id: string; merged_into_place_id: string | null; status: string }>(
      `SELECT id, merged_into_place_id, status FROM places WHERE ${isUuid ? 'id = $1' : 'slug = $1'}`,
      [idOrSlug],
    );
    const place = placeRes.rows[0];
    if (!place) {
      throw new NotFoundException({ code: 'PLACE_NOT_FOUND', message: 'Place not found.' });
    }
    const targetPlaceId =
      place.status === 'merged' && place.merged_into_place_id ? place.merged_into_place_id : place.id;

    const safePage = Math.max(1, page);
    const safeLimit = Math.min(50, Math.max(1, limit));
    const offset = (safePage - 1) * safeLimit;

    const [countRes, rowsRes] = await Promise.all([
      this.db.query<{ total: number }>(
        `SELECT COUNT(*)::int AS total FROM reviews WHERE place_id = $1 AND status = 'published'`,
        [targetPlaceId],
      ),
      this.db.query<ReviewRow>(
        `SELECT r.id, r.user_id, r.place_id, u.display_name AS author_display_name,
                r.visit_id, r.stars, r.category_ratings, r.text, r.visit_date,
                r.verification_label, r.disclosure_type, r.disclosure_note,
                r.incentive_status, r.status, r.moderation_reason, r.is_edited,
                r.edit_count, r.risk_flags, r.helpful_count, r.created_at,
                rr.body AS merchant_reply_body,
                rr.updated_at::date::text AS merchant_reply_updated_date,
                EXISTS(
                  SELECT 1 FROM review_helpful_votes hv
                  WHERE hv.review_id = r.id AND hv.user_id = $4
                ) AS viewer_voted_helpful
         FROM reviews r
         JOIN users u ON u.id = r.user_id
         LEFT JOIN review_replies rr ON rr.review_id = r.id
         WHERE r.place_id = $1 AND r.status = 'published'
         ORDER BY r.created_at DESC
         LIMIT $2 OFFSET $3`,
        [targetPlaceId, safeLimit, offset, viewerId ?? null],
      ),
    ]);

    const mediaMap = await this.hydrateReviewsMedia(rowsRes.rows.map((r) => r.id), false);
    const total = countRes.rows[0]?.total ?? 0;

    return {
      items: rowsRes.rows.map((r) => {
        const extra = r as ReviewRow & {
          merchant_reply_body?: string | null;
          merchant_reply_updated_date?: string | null;
          helpful_count?: number;
          viewer_voted_helpful?: boolean;
        };
        return {
          id: r.id,
          placeId: r.place_id,
          authorDisplayName: r.author_display_name,
          stars: r.stars,
          categoryRatings: r.category_ratings,
          text: r.text,
          visitDate: toDateOnlyString(r.visit_date),
          verificationLabel: r.verification_label,
          disclosureType: r.disclosure_type,
          disclosureNote: r.disclosure_note,
          incentiveStatus: r.incentive_status,
          isEdited: r.is_edited,
          editCount: r.edit_count,
          // Day-bucketed publication date (never exact timestamp!)
          publishedDate: r.created_at.toISOString().slice(0, 10),
          media: mediaMap.get(r.id) ?? [],
          merchantReply: extra.merchant_reply_body
            ? {
                body: extra.merchant_reply_body,
                updatedDate: extra.merchant_reply_updated_date ?? '',
              }
            : null,
          helpfulCount: Number(extra.helpful_count ?? 0),
          viewerVotedHelpful: Boolean(extra.viewer_voted_helpful),
          isOwnReview: Boolean(viewerId && viewerId === r.user_id),
        };
      }),
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    };
  }

  async listMyReviews(userId: string): Promise<MyReviewSummary[]> {
    const res = await this.db.query<ReviewRow>(
      `SELECT r.id, r.user_id, r.place_id, p.name AS place_name, p.slug AS place_slug,
              u.display_name AS author_display_name, r.visit_id, r.stars, r.category_ratings,
              r.text, r.visit_date, r.verification_label, r.disclosure_type, r.disclosure_note,
              r.incentive_status, r.status, r.moderation_reason, r.is_edited, r.edit_count,
              r.risk_flags, r.created_at
       FROM reviews r
       JOIN places p ON p.id = r.place_id
       JOIN users u ON u.id = r.user_id
       WHERE r.user_id = $1
       ORDER BY r.updated_at DESC
       LIMIT 100`,
      [userId],
    );
    const mediaMap = await this.hydrateReviewsMedia(res.rows.map((r) => r.id), true);
    return res.rows.map((r) => ({
      id: r.id,
      placeId: r.place_id,
      placeName: r.place_name ?? '',
      placeSlug: r.place_slug ?? '',
      authorDisplayName: r.author_display_name,
      stars: r.stars,
      categoryRatings: r.category_ratings,
      text: r.text,
      visitDate: toDateOnlyString(r.visit_date),
      verificationLabel: r.verification_label,
      disclosureType: r.disclosure_type,
      disclosureNote: r.disclosure_note,
      incentiveStatus: r.incentive_status,
      status: r.status,
      moderationReason: r.moderation_reason,
      riskFlags: r.risk_flags ?? [],
      visitId: r.visit_id,
      isEdited: r.is_edited,
      editCount: r.edit_count,
      publishedDate: r.created_at.toISOString().slice(0, 10),
      media: mediaMap.get(r.id) ?? [],
      isOwnReview: true,
    }));
  }

  async getReviewHistory(reviewId: string) {
    const reviewRes = await this.db.query(
      `SELECT id, status FROM reviews WHERE id = $1`,
      [reviewId],
    );
    if (!reviewRes.rows[0]) {
      throw new NotFoundException({ code: 'REVIEW_NOT_FOUND', message: 'Review not found.' });
    }
    const histRes = await this.db.query(
      `SELECT version, stars, category_ratings, text, disclosure_type, disclosure_note,
              edited_at::date::text AS edited_date
       FROM review_history
       WHERE review_id = $1
       ORDER BY version DESC`,
      [reviewId],
    );
    return {
      reviewId,
      revisions: histRes.rows,
    };
  }
}
