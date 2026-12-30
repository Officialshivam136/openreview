import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PlaceSummary } from '@openreview/shared';
import { DatabaseService } from '../db/database.service';
import { mapPlaceSummary, type PlaceRow } from '../places/places.service';

@Injectable()
export class PersonalizationService {
  constructor(private readonly db: DatabaseService) {}

  async listSavedPlaces(userId: string): Promise<PlaceSummary[]> {
    const res = await this.db.query<PlaceRow>(
      `SELECT p.id, p.slug, p.name, p.category, p.locality, p.city, p.address,
              ST_Y(p.location::geometry) AS lat,
              ST_X(p.location::geometry) AS lng,
              p.price_band, p.description, p.opening_hours, p.tags,
              p.verification_radius_meters, p.source, p.status,
              p.merged_into_place_id, p.avg_rating, p.review_count,
              p.verified_review_count, p.recent_review_count, p.has_active_offer,
              p.created_at, p.updated_at
       FROM saved_places sp
       JOIN places p ON p.id = sp.place_id
       WHERE sp.user_id = $1 AND p.status = 'active'
       ORDER BY sp.created_at DESC`,
      [userId],
    );
    return res.rows.map(mapPlaceSummary);
  }

  async savePlace(userId: string, placeId: string): Promise<{ saved: true; placeId: string }> {
    const placeRes = await this.db.query('SELECT id FROM places WHERE id = $1 AND status = $2', [
      placeId,
      'active',
    ]);
    if (!placeRes.rowCount) {
      throw new NotFoundException({ code: 'PLACE_NOT_FOUND', message: 'Active place not found.' });
    }
    await this.db.query(
      `INSERT INTO saved_places (user_id, place_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [userId, placeId],
    );
    return { saved: true, placeId };
  }

  async unsavePlace(userId: string, placeId: string): Promise<{ saved: false; placeId: string }> {
    await this.db.query('DELETE FROM saved_places WHERE user_id = $1 AND place_id = $2', [
      userId,
      placeId,
    ]);
    return { saved: false, placeId };
  }

  async toggleHelpful(
    userId: string,
    reviewId: string,
    addVote: boolean,
  ): Promise<{ reviewId: string; helpfulCount: number; viewerVotedHelpful: boolean }> {
    return this.db.withTransaction(async (client) => {
      const revRes = await client.query<{ id: string; user_id: string; status: string }>(
        'SELECT id, user_id, status FROM reviews WHERE id = $1 FOR UPDATE',
        [reviewId],
      );
      const rev = revRes.rows[0];
      if (!rev || rev.status !== 'published') {
        throw new NotFoundException({ code: 'REVIEW_NOT_FOUND', message: 'Published review not found.' });
      }
      if (addVote && rev.user_id === userId) {
        throw new BadRequestException({
          code: 'SELF_VOTE_FORBIDDEN',
          message: 'You cannot mark your own review as helpful.',
        });
      }

      if (addVote) {
        await client.query(
          `INSERT INTO review_helpful_votes (review_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [reviewId, userId],
        );
      } else {
        await client.query(
          'DELETE FROM review_helpful_votes WHERE review_id = $1 AND user_id = $2',
          [reviewId, userId],
        );
      }

      const countRes = await client.query<{ count: number }>(
        'SELECT COUNT(*)::int AS count FROM review_helpful_votes WHERE review_id = $1',
        [reviewId],
      );
      const count = Number(countRes.rows[0]?.count ?? 0);
      await client.query('UPDATE reviews SET helpful_count = $2 WHERE id = $1', [reviewId, count]);

      return {
        reviewId,
        helpfulCount: count,
        viewerVotedHelpful: addVote,
      };
    });
  }

  /**
   * Privacy-safe recommendations (FR-11):
   * - Respects opt-in `personalization` consent (no profiling if off!)
   * - Uses only saved/reviewed categories & locality — never precise coordinates!
   */
  async getRecommendations(userId?: string): Promise<{
    personalized: boolean;
    basis: string;
    items: PlaceSummary[];
  }> {
    let optedIn = false;
    if (userId) {
      const consentRes = await this.db.query<{ granted: boolean }>(
        `SELECT granted FROM consents
         WHERE user_id = $1 AND consent_type = 'personalization'
         ORDER BY recorded_at DESC
         LIMIT 1`,
        [userId],
      );
      optedIn = Boolean(consentRes.rows[0]?.granted);
    }

    if (userId && optedIn) {
      const prefsRes = await this.db.query<{ category: string; locality: string }>(
        `SELECT p.category, p.locality
         FROM (
           SELECT place_id FROM saved_places WHERE user_id = $1
           UNION
           SELECT place_id FROM reviews WHERE user_id = $1
         ) u
         JOIN places p ON p.id = u.place_id`,
        [userId],
      );
      const categories = Array.from(new Set(prefsRes.rows.map((r) => r.category)));
      const localities = Array.from(new Set(prefsRes.rows.map((r) => r.locality)));

      if (categories.length > 0) {
        const res = await this.db.query<PlaceRow>(
          `SELECT p.id, p.slug, p.name, p.category, p.locality, p.city, p.address,
                  ST_Y(p.location::geometry) AS lat,
                  ST_X(p.location::geometry) AS lng,
                  p.price_band, p.description, p.opening_hours, p.tags,
                  p.verification_radius_meters, p.source, p.status,
                  p.merged_into_place_id, p.avg_rating, p.review_count,
                  p.verified_review_count, p.recent_review_count, p.has_active_offer,
                  p.created_at, p.updated_at
           FROM places p
           WHERE p.status = 'active'
             AND p.category = ANY($2::text[])
             AND NOT EXISTS (
               SELECT 1 FROM saved_places sp WHERE sp.user_id = $1 AND sp.place_id = p.id
             )
           ORDER BY CASE WHEN p.locality = ANY($3::text[]) THEN 0 ELSE 1 END,
                    p.verified_review_count DESC,
                    p.avg_rating DESC NULLS LAST,
                    p.has_active_offer DESC
           LIMIT 6`,
          [userId, categories, localities],
        );
        if (res.rows.length > 0) {
          return {
            personalized: true,
            basis: 'Opt-in category & locality preferences (no precise location used).',
            items: res.rows.map(mapPlaceSummary),
          };
        }
      }
    }

    const fallback = await this.db.query<PlaceRow>(
      `SELECT p.id, p.slug, p.name, p.category, p.locality, p.city, p.address,
              ST_Y(p.location::geometry) AS lat,
              ST_X(p.location::geometry) AS lng,
              p.price_band, p.description, p.opening_hours, p.tags,
              p.verification_radius_meters, p.source, p.status,
              p.merged_into_place_id, p.avg_rating, p.review_count,
              p.verified_review_count, p.recent_review_count, p.has_active_offer,
              p.created_at, p.updated_at
       FROM places p
       WHERE p.status = 'active'
       ORDER BY p.verified_review_count DESC, p.has_active_offer DESC, p.avg_rating DESC NULLS LAST, p.name ASC
       LIMIT 6`,
    );
    return {
      personalized: false,
      basis: 'Popular pilot venues (enable personalization consent for category-based picks).',
      items: fallback.rows.map(mapPlaceSummary),
    };
  }
}
