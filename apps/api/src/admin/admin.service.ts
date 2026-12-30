import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import type {
  CreatePlaceInput,
  DuplicateCandidateGroup,
  ListPlacesQuery,
  MergePlacesInput,
  PlaceDetail,
  UpdatePlaceInput,
} from '@openreview/shared';
import { DatabaseService } from '../db/database.service';
import { AuditService } from '../audit/audit.service';
import { slugify } from '../common/crypto.util';
import { mapPlaceDetail, mapPlaceSummary, PlacesService, type PlaceRow } from '../places/places.service';
import { recalculatePlaceAggregates } from '../reviews/reviews.service';
import type { AuthUser } from '../common/auth.types';

@Injectable()
export class AdminService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly places: PlacesService,
  ) {}

  listPlaces(query: ListPlacesQuery) {
    return this.places.listPlaces({ ...query, includeInactive: true }, true);
  }

  async createPlace(input: CreatePlaceInput, actor: AuthUser): Promise<PlaceDetail> {
    const baseSlug = slugify(`${input.name}-${input.locality}`) || 'place';
    const slug = `${baseSlug}-${randomBytes(3).toString('hex')}`;
    const openingHours = input.openingHoursSummary ? { summary: input.openingHoursSummary } : null;

    return this.db.withTransaction(async (client) => {
      const res = await client.query<PlaceRow>(
        `INSERT INTO places (
           slug, name, category, locality, city, address, location, price_band,
           description, opening_hours, tags, verification_radius_meters, source, created_by
         )
         VALUES (
           $1, $2, $3, $4, $5, $6,
           ST_SetSRID(ST_MakePoint($8, $7), 4326)::geography,
           $9, $10, $11::jsonb, $12::text[], $13, $14, $15
         )
         RETURNING id, slug, name, category, locality, city, address,
                   ST_Y(location::geometry) AS lat,
                   ST_X(location::geometry) AS lng,
                   price_band, description, opening_hours, tags,
                   verification_radius_meters, source, status,
                   merged_into_place_id, avg_rating, review_count,
                   verified_review_count, recent_review_count, has_active_offer,
                   created_at, updated_at`,
        [
          slug,
          input.name,
          input.category,
          input.locality,
          input.city,
          input.address,
          input.lat,
          input.lng,
          input.priceBand,
          input.description ?? null,
          openingHours ? JSON.stringify(openingHours) : null,
          input.tags,
          input.verificationRadiusMeters,
          input.source,
          actor.id,
        ],
      );
      const created = mapPlaceDetail(res.rows[0]);
      await this.audit.record(
        {
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'place.created',
          targetType: 'place',
          targetId: created.id,
          metadata: { name: created.name, locality: created.locality, category: created.category },
        },
        client,
      );
      return created;
    });
  }

  async updatePlace(id: string, input: UpdatePlaceInput, actor: AuthUser): Promise<PlaceDetail> {
    return this.db.withTransaction(async (client) => {
      const existingRes = await client.query<PlaceRow>(
        `SELECT id, opening_hours, ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng
         FROM places WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const existing = existingRes.rows[0];
      if (!existing) {
        throw new NotFoundException({ code: 'PLACE_NOT_FOUND', message: 'Place not found.' });
      }

      const nextLat = input.lat ?? Number(existing.lat);
      const nextLng = input.lng ?? Number(existing.lng);
      const nextOpeningHours =
        input.openingHoursSummary !== undefined
          ? input.openingHoursSummary
            ? { ...(existing.opening_hours ?? {}), summary: input.openingHoursSummary }
            : null
          : existing.opening_hours;

      const updatedRes = await client.query<PlaceRow>(
        `UPDATE places
         SET name = COALESCE($2, name),
             category = COALESCE($3, category),
             locality = COALESCE($4, locality),
             city = COALESCE($5, city),
             address = COALESCE($6, address),
             location = ST_SetSRID(ST_MakePoint($8, $7), 4326)::geography,
             price_band = COALESCE($9, price_band),
             description = COALESCE($10, description),
             opening_hours = $11::jsonb,
             tags = COALESCE($12::text[], tags),
             verification_radius_meters = COALESCE($13, verification_radius_meters),
             source = COALESCE($14, source),
             status = COALESCE($15, status),
             updated_at = NOW()
         WHERE id = $1
         RETURNING id, slug, name, category, locality, city, address,
                   ST_Y(location::geometry) AS lat,
                   ST_X(location::geometry) AS lng,
                   price_band, description, opening_hours, tags,
                   verification_radius_meters, source, status,
                   merged_into_place_id, avg_rating, review_count,
                   verified_review_count, recent_review_count, has_active_offer,
                   created_at, updated_at`,
        [
          id,
          input.name ?? null,
          input.category ?? null,
          input.locality ?? null,
          input.city ?? null,
          input.address ?? null,
          nextLat,
          nextLng,
          input.priceBand ?? null,
          input.description ?? null,
          nextOpeningHours ? JSON.stringify(nextOpeningHours) : null,
          input.tags ?? null,
          input.verificationRadiusMeters ?? null,
          input.source ?? null,
          input.status ?? null,
        ],
      );

      await this.audit.record(
        {
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'place.updated',
          targetType: 'place',
          targetId: id,
          metadata: { fields: Object.keys(input) },
        },
        client,
      );

      return mapPlaceDetail(updatedRes.rows[0]);
    });
  }

  async findDuplicateCandidates(): Promise<DuplicateCandidateGroup[]> {
    const res = await this.db.query<{
      distance_meters: number;
      name_similarity: number;
      p1_id: string;
      p1_slug: string;
      p1_name: string;
      p1_category: PlaceRow['category'];
      p1_locality: string;
      p1_city: string;
      p1_address: string;
      p1_lat: number;
      p1_lng: number;
      p1_price_band: PlaceRow['price_band'];
      p1_avg_rating: string | null;
      p1_review_count: number;
      p1_verified_review_count: number;
      p1_recent_review_count: number;
      p1_verification_radius_meters: number;
      p1_status: PlaceRow['status'];
      p1_source: string;
      p1_opening_hours: PlaceRow['opening_hours'];
      p1_tags: string[];
      p1_has_active_offer: boolean;
      p2_id: string;
      p2_slug: string;
      p2_name: string;
      p2_category: PlaceRow['category'];
      p2_locality: string;
      p2_city: string;
      p2_address: string;
      p2_lat: number;
      p2_lng: number;
      p2_price_band: PlaceRow['price_band'];
      p2_avg_rating: string | null;
      p2_review_count: number;
      p2_verified_review_count: number;
      p2_recent_review_count: number;
      p2_verification_radius_meters: number;
      p2_status: PlaceRow['status'];
      p2_source: string;
      p2_opening_hours: PlaceRow['opening_hours'];
      p2_tags: string[];
      p2_has_active_offer: boolean;
    }>(`
      SELECT
        ST_Distance(a.location, b.location) AS distance_meters,
        similarity(LOWER(a.name), LOWER(b.name)) AS name_similarity,
        a.id AS p1_id, a.slug AS p1_slug, a.name AS p1_name, a.category AS p1_category,
        a.locality AS p1_locality, a.city AS p1_city, a.address AS p1_address,
        ST_Y(a.location::geometry) AS p1_lat, ST_X(a.location::geometry) AS p1_lng,
        a.price_band AS p1_price_band, a.avg_rating AS p1_avg_rating,
        a.review_count AS p1_review_count, a.verified_review_count AS p1_verified_review_count,
        a.recent_review_count AS p1_recent_review_count,
        a.verification_radius_meters AS p1_verification_radius_meters,
        a.status AS p1_status, a.source AS p1_source, a.opening_hours AS p1_opening_hours,
        a.tags AS p1_tags, a.has_active_offer AS p1_has_active_offer,
        b.id AS p2_id, b.slug AS p2_slug, b.name AS p2_name, b.category AS p2_category,
        b.locality AS p2_locality, b.city AS p2_city, b.address AS p2_address,
        ST_Y(b.location::geometry) AS p2_lat, ST_X(b.location::geometry) AS p2_lng,
        b.price_band AS p2_price_band, b.avg_rating AS p2_avg_rating,
        b.review_count AS p2_review_count, b.verified_review_count AS p2_verified_review_count,
        b.recent_review_count AS p2_recent_review_count,
        b.verification_radius_meters AS p2_verification_radius_meters,
        b.status AS p2_status, b.source AS p2_source, b.opening_hours AS p2_opening_hours,
        b.tags AS p2_tags, b.has_active_offer AS p2_has_active_offer
      FROM places a
      JOIN places b ON a.id < b.id
      WHERE a.status = 'active'
        AND b.status = 'active'
        AND ST_DWithin(a.location, b.location, 150)
        AND similarity(LOWER(a.name), LOWER(b.name)) >= 0.45
      ORDER BY name_similarity DESC, distance_meters ASC
      LIMIT 50
    `);

    const now = new Date();
    return res.rows.map((r) => ({
      distanceMeters: Math.round(Number(r.distance_meters)),
      nameSimilarity: Number(Number(r.name_similarity).toFixed(2)),
      primaryPlace: mapPlaceSummary({
        id: r.p1_id,
        slug: r.p1_slug,
        name: r.p1_name,
        category: r.p1_category,
        locality: r.p1_locality,
        city: r.p1_city,
        address: r.p1_address,
        lat: r.p1_lat,
        lng: r.p1_lng,
        price_band: r.p1_price_band,
        description: null,
        opening_hours: r.p1_opening_hours,
        tags: r.p1_tags,
        verification_radius_meters: r.p1_verification_radius_meters,
        source: r.p1_source,
        status: r.p1_status,
        merged_into_place_id: null,
        avg_rating: r.p1_avg_rating,
        review_count: r.p1_review_count,
        verified_review_count: r.p1_verified_review_count,
        recent_review_count: r.p1_recent_review_count,
        has_active_offer: r.p1_has_active_offer,
        created_at: now,
        updated_at: now,
      }),
      duplicatePlace: mapPlaceSummary({
        id: r.p2_id,
        slug: r.p2_slug,
        name: r.p2_name,
        category: r.p2_category,
        locality: r.p2_locality,
        city: r.p2_city,
        address: r.p2_address,
        lat: r.p2_lat,
        lng: r.p2_lng,
        price_band: r.p2_price_band,
        description: null,
        opening_hours: r.p2_opening_hours,
        tags: r.p2_tags,
        verification_radius_meters: r.p2_verification_radius_meters,
        source: r.p2_source,
        status: r.p2_status,
        merged_into_place_id: null,
        avg_rating: r.p2_avg_rating,
        review_count: r.p2_review_count,
        verified_review_count: r.p2_verified_review_count,
        recent_review_count: r.p2_recent_review_count,
        has_active_offer: r.p2_has_active_offer,
        created_at: now,
        updated_at: now,
      }),
    }));
  }

  async mergePlaces(input: MergePlacesInput, actor: AuthUser) {
    return this.db.withTransaction(async (client) => {
      const ids = [input.primaryPlaceId, input.duplicatePlaceId].sort();
      const locked = await client.query<PlaceRow>(
        `SELECT id, slug, name, category, locality, city, address,
                ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng,
                price_band, description, opening_hours, tags, verification_radius_meters,
                source, status, merged_into_place_id, avg_rating, review_count,
                verified_review_count, recent_review_count, has_active_offer,
                created_at, updated_at
         FROM places WHERE id = ANY($1::uuid[]) FOR UPDATE`,
        [ids],
      );

      const primary = locked.rows.find((p) => p.id === input.primaryPlaceId);
      const duplicate = locked.rows.find((p) => p.id === input.duplicatePlaceId);
      if (!primary || !duplicate) {
        throw new NotFoundException({
          code: 'PLACE_NOT_FOUND',
          message: 'One or both places could not be found.',
        });
      }
      if (primary.status === 'merged') {
        throw new BadRequestException({
          code: 'PRIMARY_ALREADY_MERGED',
          message: 'Cannot merge into a place that is itself already merged.',
        });
      }
      if (duplicate.status === 'merged') {
        throw new BadRequestException({
          code: 'DUPLICATE_ALREADY_MERGED',
          message: 'Duplicate place has already been merged.',
        });
      }

      const mergedTags = Array.from(new Set([...(primary.tags ?? []), ...(duplicate.tags ?? [])])).slice(
        0,
        20,
      );

      await client.query(
        `UPDATE places
         SET status = 'merged',
             merged_into_place_id = $2,
             updated_at = NOW()
         WHERE id = $1`,
        [duplicate.id, primary.id],
      );

      // Reparent visits, media, and non-conflicting drafts/reviews onto the canonical venue.
      await client.query('UPDATE visits SET place_id = $2 WHERE place_id = $1', [
        duplicate.id,
        primary.id,
      ]);
      await client.query('UPDATE review_media SET place_id = $2 WHERE place_id = $1', [
        duplicate.id,
        primary.id,
      ]);
      await client.query(
        `UPDATE review_drafts d
         SET place_id = $2
         WHERE d.place_id = $1
           AND NOT EXISTS (
             SELECT 1 FROM review_drafts x WHERE x.user_id = d.user_id AND x.place_id = $2
           )`,
        [duplicate.id, primary.id],
      );
      await client.query(
        `UPDATE reviews r
         SET place_id = $2
         WHERE r.place_id = $1
           AND NOT EXISTS (
             SELECT 1 FROM reviews x
             WHERE x.user_id = r.user_id AND x.place_id = $2 AND x.status NOT IN ('removed', 'deleted')
           )`,
        [duplicate.id, primary.id],
      );
      await client.query('UPDATE offers SET place_id = $2 WHERE place_id = $1', [
        duplicate.id,
        primary.id,
      ]);
      await client.query('UPDATE partner_qr_tokens SET place_id = $2 WHERE place_id = $1', [
        duplicate.id,
        primary.id,
      ]);
      await client.query('UPDATE receipt_verifications SET place_id = $2 WHERE place_id = $1', [
        duplicate.id,
        primary.id,
      ]);
      await client.query(
        `INSERT INTO saved_places (user_id, place_id)
         SELECT user_id, $2 FROM saved_places WHERE place_id = $1
         ON CONFLICT DO NOTHING`,
        [duplicate.id, primary.id],
      );
      await client.query('DELETE FROM saved_places WHERE place_id = $1', [duplicate.id]);
      await client.query('UPDATE review_replies SET place_id = $2 WHERE place_id = $1', [
        duplicate.id,
        primary.id,
      ]);
      await client.query(
        `UPDATE place_claims c
         SET place_id = $2
         WHERE c.place_id = $1
           AND NOT EXISTS (
             SELECT 1 FROM place_claims x
             WHERE x.place_id = $2 AND x.merchant_user_id = c.merchant_user_id AND x.status IN ('pending', 'approved')
           )`,
        [duplicate.id, primary.id],
      );

      await recalculatePlaceAggregates(client, primary.id);

      const updatedPrimary = await client.query<PlaceRow>(
        `UPDATE places
         SET tags = $2::text[],
             updated_at = NOW()
         WHERE id = $1
         RETURNING id, slug, name, category, locality, city, address,
                   ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng,
                   price_band, description, opening_hours, tags, verification_radius_meters,
                   source, status, merged_into_place_id, avg_rating, review_count,
                   verified_review_count, recent_review_count, has_active_offer,
                   created_at, updated_at`,
        [primary.id, mergedTags],
      );

      await client.query(
        `INSERT INTO place_merges (primary_place_id, duplicate_place_id, merged_by, reason, previous_snapshot)
         VALUES ($1, $2, $3, $4, $5::jsonb)`,
        [primary.id, duplicate.id, actor.id, input.reason, JSON.stringify(duplicate)],
      );

      await this.audit.record(
        {
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'place.merged',
          targetType: 'place',
          targetId: primary.id,
          reason: input.reason,
          metadata: {
            duplicatePlaceId: duplicate.id,
            duplicateName: duplicate.name,
            primaryName: primary.name,
          },
        },
        client,
      );

      return {
        primaryPlace: mapPlaceDetail(updatedPrimary.rows[0]),
        mergedDuplicateId: duplicate.id,
      };
    });
  }

  async listAuditEvents(page = 1, limit = 50) {
    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 50));
    const offset = (safePage - 1) * safeLimit;
    const [countRes, rowsRes] = await Promise.all([
      this.db.query<{ total: number }>('SELECT COUNT(*)::int AS total FROM audit_events'),
      this.db.query(
        `SELECT a.id, a.actor_user_id, a.actor_role, a.action, a.target_type, a.target_id,
                a.reason, a.metadata, a.created_at, u.email AS actor_email
         FROM audit_events a
         LEFT JOIN users u ON u.id = a.actor_user_id
         ORDER BY a.created_at DESC
         LIMIT $1 OFFSET $2`,
        [safeLimit, offset],
      ),
    ]);
    const total = countRes.rows[0]?.total ?? 0;
    return {
      items: rowsRes.rows,
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    };
  }
}
