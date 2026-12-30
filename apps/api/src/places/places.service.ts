import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  ListPlacesQuery,
  OpeningHours,
  PaginatedResult,
  PlaceDetail,
  PlaceSummary,
} from '@openreview/shared';
import { DatabaseService } from '../db/database.service';

export interface PlaceRow {
  id: string;
  slug: string;
  name: string;
  category: PlaceSummary['category'];
  locality: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  price_band: PlaceSummary['priceBand'];
  description: string | null;
  opening_hours: OpeningHours | null;
  tags: string[];
  verification_radius_meters: number;
  source: string;
  status: PlaceSummary['status'];
  merged_into_place_id: string | null;
  avg_rating: string | null;
  review_count: number;
  verified_review_count: number;
  recent_review_count: number;
  has_active_offer: boolean;
  distance_meters?: number | null;
  created_at: Date;
  updated_at: Date;
}

export function mapPlaceSummary(row: PlaceRow): PlaceSummary {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    category: row.category,
    locality: row.locality,
    city: row.city,
    address: row.address,
    lat: Number(row.lat),
    lng: Number(row.lng),
    priceBand: row.price_band,
    avgRating: row.avg_rating !== null ? Number(row.avg_rating) : null,
    reviewCount: Number(row.review_count),
    verifiedReviewCount: Number(row.verified_review_count),
    recentReviewCount: Number(row.recent_review_count),
    distanceMeters:
      row.distance_meters !== undefined && row.distance_meters !== null
        ? Math.round(Number(row.distance_meters))
        : null,
    verificationRadiusMeters: Number(row.verification_radius_meters),
    status: row.status,
    source: row.source,
    openingHoursSummary: row.opening_hours?.summary ?? null,
    tags: row.tags ?? [],
    hasActiveOffer: Boolean(row.has_active_offer),
  };
}

export function mapPlaceDetail(row: PlaceRow): PlaceDetail {
  return {
    ...mapPlaceSummary(row),
    description: row.description,
    openingHours: row.opening_hours,
    mergedIntoPlaceId: row.merged_into_place_id,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    recentReviews: [],
  };
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class PlacesService {
  constructor(private readonly db: DatabaseService) {}

  async listPlaces(query: ListPlacesQuery, allowInactive = false): Promise<PaginatedResult<PlaceSummary>> {
    const conditions: string[] = [];
    const params: unknown[] = [];
    const addParam = (val: unknown) => {
      params.push(val);
      return `$${params.length}`;
    };

    if (!(allowInactive && query.includeInactive)) {
      conditions.push(`p.status = 'active'`);
    }

    if (query.category) {
      conditions.push(`p.category = ${addParam(query.category)}`);
    }
    if (query.locality) {
      conditions.push(`LOWER(p.locality) = LOWER(${addParam(query.locality)})`);
    }
    if (query.priceBand) {
      conditions.push(`p.price_band = ${addParam(query.priceBand)}`);
    }
    if (query.minRating) {
      conditions.push(`p.avg_rating >= ${addParam(query.minRating)}`);
    }
    if (query.verifiedOnly) {
      conditions.push(`p.verified_review_count > 0`);
    }

    let searchScoreExpr = '0';
    if (query.q && query.q.trim().length > 0) {
      const qParam = addParam(query.q.trim());
      const likeParam = addParam(`%${query.q.trim()}%`);
      conditions.push(
        `(p.name ILIKE ${likeParam}
          OR p.locality ILIKE ${likeParam}
          OR p.address ILIKE ${likeParam}
          OR EXISTS (SELECT 1 FROM unnest(p.tags) AS t WHERE t ILIKE ${likeParam})
          OR similarity(p.name, ${qParam}) > 0.2)`,
      );
      searchScoreExpr = `GREATEST(similarity(p.name, ${qParam}), similarity(p.locality, ${qParam}))`;
    }

    const hasGeo = query.lat !== undefined && query.lng !== undefined;
    let distanceExpr = 'NULL::double precision';
    if (hasGeo) {
      const lngParam = addParam(query.lng);
      const latParam = addParam(query.lat);
      const pointExpr = `ST_SetSRID(ST_MakePoint(${lngParam}, ${latParam}), 4326)::geography`;
      distanceExpr = `ST_Distance(p.location, ${pointExpr})`;
      if (query.radius) {
        const radiusParam = addParam(query.radius);
        conditions.push(`ST_DWithin(p.location, ${pointExpr}, ${radiusParam})`);
      }
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    let orderBy: string;
    switch (query.sort) {
      case 'distance':
        orderBy = hasGeo ? `distance_meters ASC NULLS LAST, p.name ASC` : `p.name ASC`;
        break;
      case 'rating':
        orderBy = `p.avg_rating DESC NULLS LAST, p.review_count DESC, p.name ASC`;
        break;
      case 'recent':
        orderBy = `p.recent_review_count DESC, p.updated_at DESC, p.name ASC`;
        break;
      case 'relevance':
      default:
        orderBy = query.q
          ? `${searchScoreExpr} DESC, p.verified_review_count DESC, p.name ASC`
          : hasGeo
            ? `distance_meters ASC NULLS LAST, p.verified_review_count DESC, p.name ASC`
            : `p.verified_review_count DESC, p.avg_rating DESC NULLS LAST, p.name ASC`;
        break;
    }

    const countSql = `SELECT COUNT(*)::int AS total FROM places p ${whereClause}`;
    const countRes = await this.db.query<{ total: number }>(countSql, params);
    const total = countRes.rows[0]?.total ?? 0;

    const offset = (query.page - 1) * query.limit;
    const limitParam = addParam(query.limit);
    const offsetParam = addParam(offset);

    const dataSql = `
      SELECT p.id, p.slug, p.name, p.category, p.locality, p.city, p.address,
             ST_Y(p.location::geometry) AS lat,
             ST_X(p.location::geometry) AS lng,
             p.price_band, p.description, p.opening_hours, p.tags,
             p.verification_radius_meters, p.source, p.status,
             p.merged_into_place_id, p.avg_rating, p.review_count,
             p.verified_review_count, p.recent_review_count, p.has_active_offer,
             ${distanceExpr} AS distance_meters,
             p.created_at, p.updated_at
      FROM places p
      ${whereClause}
      ORDER BY ${orderBy}
      LIMIT ${limitParam} OFFSET ${offsetParam}
    `;

    const dataRes = await this.db.query<PlaceRow>(dataSql, params);
    return {
      items: dataRes.rows.map(mapPlaceSummary),
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    };
  }

  async getMetaSummary() {
    const [categoriesRes, localitiesRes, totalsRes] = await Promise.all([
      this.db.query<{ category: string; count: number }>(
        `SELECT category, COUNT(*)::int AS count FROM places WHERE status = 'active' GROUP BY category ORDER BY count DESC`,
      ),
      this.db.query<{ locality: string; city: string; count: number }>(
        `SELECT locality, city, COUNT(*)::int AS count FROM places WHERE status = 'active' GROUP BY locality, city ORDER BY count DESC`,
      ),
      this.db.query<{ total: number; verified_places: number }>(
        `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE verified_review_count > 0)::int AS verified_places
         FROM places WHERE status = 'active'`,
      ),
    ]);

    return {
      totalActivePlaces: totalsRes.rows[0]?.total ?? 0,
      placesWithVerifiedReviews: totalsRes.rows[0]?.verified_places ?? 0,
      categories: categoriesRes.rows,
      localities: localitiesRes.rows,
    };
  }

  async getPlaceByIdOrSlug(idOrSlug: string): Promise<PlaceDetail> {
    const isUuid = UUID_REGEX.test(idOrSlug);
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
       WHERE ${isUuid ? 'p.id = $1' : 'p.slug = $1'}`,
      [idOrSlug],
    );

    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException({ code: 'PLACE_NOT_FOUND', message: 'Place not found.' });
    }

    // Follow one hop if this place was merged into a canonical venue.
    if (row.status === 'merged' && row.merged_into_place_id) {
      const target = await this.db.query<PlaceRow>(
        `SELECT p.id, p.slug, p.name, p.category, p.locality, p.city, p.address,
                ST_Y(p.location::geometry) AS lat,
                ST_X(p.location::geometry) AS lng,
                p.price_band, p.description, p.opening_hours, p.tags,
                p.verification_radius_meters, p.source, p.status,
                p.merged_into_place_id, p.avg_rating, p.review_count,
                p.verified_review_count, p.recent_review_count, p.has_active_offer,
                p.created_at, p.updated_at
         FROM places p
         WHERE p.id = $1`,
        [row.merged_into_place_id],
      );
      if (target.rows[0]) {
        return mapPlaceDetail(target.rows[0]);
      }
    }

    return mapPlaceDetail(row);
  }
}
