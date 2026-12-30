import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import type { VisitChallengeResponse, VisitCheckInput, VisitSummary } from '@openreview/shared';
import { APP_CONFIG, type AppConfig } from '../config/env';
import { DatabaseService } from '../db/database.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { FraudService } from '../fraud/fraud.service';
import { encryptAesGcm, sha256Hex } from '../common/crypto.util';

interface VisitRow {
  id: string;
  user_id: string;
  place_id: string;
  place_name?: string;
  place_slug?: string;
  evidence_type: VisitSummary['evidenceType'];
  status: VisitSummary['status'];
  risk_band: VisitSummary['riskBand'];
  failure_reason: string | null;
  distance_meters: number | null;
  accuracy_meters: number | null;
  raw_proof_purged_at: Date | null;
  verified_at: Date | null;
  expires_at: Date | null;
  created_at: Date;
}

function mapVisitRow(row: VisitRow): VisitSummary {
  return {
    id: row.id,
    placeId: row.place_id,
    placeName: row.place_name,
    placeSlug: row.place_slug,
    evidenceType: row.evidence_type,
    status: row.status,
    riskBand: row.risk_band,
    failureReason: row.failure_reason,
    distanceMeters: row.distance_meters !== null ? Number(row.distance_meters) : null,
    accuracyMeters: row.accuracy_meters !== null ? Number(row.accuracy_meters) : null,
    verifiedAt: row.verified_at ? row.verified_at.toISOString() : null,
    expiresAt: row.expires_at ? row.expires_at.toISOString() : null,
    rawProofPurged: Boolean(row.raw_proof_purged_at),
    createdAt: row.created_at.toISOString(),
  };
}

@Injectable()
export class VisitsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(VisitsService.name);
  private purgeTimer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: DatabaseService,
    private readonly analytics: AnalyticsService,
    private readonly fraudService: FraudService,
  ) {}

  onModuleInit() {
    // Hourly retention cleanup for raw encrypted location proof (PRD: 24h retention)
    this.purgeTimer = setInterval(() => {
      this.purgeExpiredRawProofs().catch((err) =>
        this.logger.warn(`Raw proof cleanup failed: ${(err as Error).message}`),
      );
    }, 60 * 60 * 1000);
    this.purgeTimer.unref();
  }

  onModuleDestroy() {
    if (this.purgeTimer) {
      clearInterval(this.purgeTimer);
      this.purgeTimer = null;
    }
  }

  async createChallenge(userId: string, placeId: string): Promise<VisitChallengeResponse> {
    const placeRes = await this.db.query<{
      id: string;
      verification_radius_meters: number;
      status: string;
    }>('SELECT id, verification_radius_meters, status FROM places WHERE id = $1', [placeId]);
    const place = placeRes.rows[0];
    if (!place || place.status !== 'active') {
      throw new NotFoundException({ code: 'PLACE_NOT_FOUND', message: 'Active place not found.' });
    }

    const nonce = randomBytes(24).toString('base64url');
    const nonceHash = sha256Hex(nonce);
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

    const inserted = await this.db.query<{ id: string }>(
      `INSERT INTO visit_challenges (user_id, place_id, nonce_hash, expires_at)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [userId, placeId, nonceHash, expiresAt],
    );

    return {
      challengeId: inserted.rows[0].id,
      nonce,
      expiresAt: expiresAt.toISOString(),
      verificationRadiusMeters: Number(place.verification_radius_meters),
      maxAccuracyMeters: this.config.pilot.verificationMaxAccuracyM,
      maxFixAgeSeconds: this.config.pilot.verificationMaxFixAgeS,
    };
  }

  async checkVisit(userId: string, input: VisitCheckInput): Promise<VisitSummary> {
    const placeRes = await this.db.query<{
      id: string;
      locality: string;
      category: string;
      verification_radius_meters: number;
      status: string;
    }>('SELECT id, locality, category, verification_radius_meters, status FROM places WHERE id = $1', [
      input.placeId,
    ]);
    const place = placeRes.rows[0];
    if (!place || place.status !== 'active') {
      throw new NotFoundException({ code: 'PLACE_NOT_FOUND', message: 'Active place not found.' });
    }

    const recordAttempt = async (opts: {
      evidenceType: VisitSummary['evidenceType'];
      status: VisitSummary['status'];
      riskBand: VisitSummary['riskBand'];
      failureReason: string | null;
      challengeId?: string | null;
      distanceMeters?: number | null;
      accuracyMeters?: number | null;
      rawProofEnc?: string | null;
      verifiedAt?: Date | null;
      expiresAt?: Date | null;
    }): Promise<VisitSummary> => {
      const retentionExpires = opts.rawProofEnc
        ? new Date(Date.now() + this.config.pilot.rawProofRetentionHours * 3600 * 1000)
        : null;

      const res = await this.db.query<VisitRow>(
        `INSERT INTO visits (
           user_id, place_id, challenge_id, evidence_type, status, risk_band, failure_reason,
           distance_meters, accuracy_meters, raw_proof_enc, raw_proof_expires_at,
           verified_at, expires_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         RETURNING id, user_id, place_id, evidence_type, status, risk_band, failure_reason,
                   distance_meters, accuracy_meters, raw_proof_purged_at, verified_at, expires_at, created_at`,
        [
          userId,
          input.placeId,
          opts.challengeId ?? null,
          opts.evidenceType,
          opts.status,
          opts.riskBand,
          opts.failureReason,
          opts.distanceMeters ?? null,
          opts.accuracyMeters ?? null,
          opts.rawProofEnc ?? null,
          retentionExpires,
          opts.verifiedAt ?? null,
          opts.expiresAt ?? null,
        ],
      );

      // Privacy-safe analytics event (no coordinates ever recorded!)
      await this.analytics
        .track(
          {
            eventName: 'verification_result',
            placeId: input.placeId,
            locality: place.locality,
            category: place.category as 'restaurant' | 'cafe' | 'street_food' | 'attraction',
            metadata: {
              status: opts.status,
              riskBand: opts.riskBand,
              failureReason: opts.failureReason ?? 'none',
            },
          },
          userId,
        )
        .catch(() => {});

      return mapVisitRow(res.rows[0]);
    };

    // 1. Permission denied does NOT block unverified reviews.
    if (input.permissionStatus === 'denied') {
      return recordAttempt({
        evidenceType: 'none',
        status: 'not_verified',
        riskBand: 'low',
        failureReason: 'PERMISSION_DENIED',
      });
    }

    // 2. Verify latest server-side location consent.
    const consentRes = await this.db.query<{ granted: boolean }>(
      `SELECT granted FROM consents
       WHERE user_id = $1 AND consent_type = 'location_verification'
       ORDER BY recorded_at DESC
       LIMIT 1`,
      [userId],
    );
    if (!consentRes.rows[0]?.granted) {
      return recordAttempt({
        evidenceType: 'none',
        status: 'not_verified',
        riskBand: 'low',
        failureReason: 'CONSENT_REQUIRED',
      });
    }

    // 3. Validate one-time server challenge atomically (replay prevention).
    if (!input.challengeId || !input.nonce) {
      return recordAttempt({
        evidenceType: 'on_site_gps',
        status: 'not_verified',
        riskBand: 'medium',
        failureReason: 'MISSING_CHALLENGE',
      });
    }

    const challengeValid = await this.db.withTransaction(async (client) => {
      const chRes = await client.query<{
        id: string;
        nonce_hash: string;
        expires_at: Date;
        used_at: Date | null;
      }>(
        `SELECT id, nonce_hash, expires_at, used_at
         FROM visit_challenges
         WHERE id = $1 AND user_id = $2 AND place_id = $3
         FOR UPDATE`,
        [input.challengeId, userId, input.placeId],
      );
      const ch = chRes.rows[0];
      if (!ch) return { ok: false as const, reason: 'CHALLENGE_NOT_FOUND' };
      if (ch.used_at) return { ok: false as const, reason: 'CHALLENGE_REPLAYED' };
      if (ch.expires_at.getTime() < Date.now()) return { ok: false as const, reason: 'CHALLENGE_EXPIRED' };
      if (ch.nonce_hash !== sha256Hex(input.nonce!)) {
        return { ok: false as const, reason: 'CHALLENGE_NONCE_MISMATCH' };
      }
      await client.query('UPDATE visit_challenges SET used_at = NOW() WHERE id = $1', [ch.id]);
      return { ok: true as const, challengeId: ch.id };
    });

    if (!challengeValid.ok) {
      if (challengeValid.reason === 'CHALLENGE_REPLAYED') {
        await this.fraudService
          .recordAlert({
            alertType: 'challenge_replay',
            severity: 'high',
            userId,
            placeId: input.placeId,
            targetType: 'visit_challenge',
            targetId: input.challengeId,
            summary: 'One-time location check challenge nonce was replayed.',
          })
          .catch(() => {});
      }
      return recordAttempt({
        evidenceType: 'on_site_gps',
        status: 'not_verified',
        riskBand: challengeValid.reason === 'CHALLENGE_REPLAYED' ? 'high' : 'medium',
        failureReason: challengeValid.reason,
      });
    }

    // 4. Require location fix fields
    if (
      input.lat === undefined ||
      input.lng === undefined ||
      input.accuracyMeters === undefined ||
      !input.fixCapturedAt
    ) {
      return recordAttempt({
        evidenceType: 'on_site_gps',
        status: 'not_verified',
        riskBand: 'low',
        failureReason: 'INCOMPLETE_LOCATION_FIX',
        challengeId: challengeValid.challengeId,
      });
    }

    // Encrypt raw proof immediately (AES-256-GCM; 24h auto-purge)
    const rawProofEnc = encryptAesGcm(
      JSON.stringify({
        lat: input.lat,
        lng: input.lng,
        accuracyMeters: input.accuracyMeters,
        fixCapturedAt: input.fixCapturedAt,
      }),
      this.config.rawProofEncryptionKey,
    );

    const accuracyMeters = Math.round(input.accuracyMeters);
    const fixAgeSeconds = (Date.now() - new Date(input.fixCapturedAt).getTime()) / 1000;

    // 5. Freshness check (≤ 60s default, also reject clock skew > 30s in future)
    if (fixAgeSeconds > this.config.pilot.verificationMaxFixAgeS || fixAgeSeconds < -30) {
      return recordAttempt({
        evidenceType: 'on_site_gps',
        status: 'not_verified',
        riskBand: 'medium',
        failureReason: 'STALE_LOCATION_FIX',
        challengeId: challengeValid.challengeId,
        accuracyMeters,
        rawProofEnc,
      });
    }

    // 6. Compute exact distance via PostGIS geography
    const distRes = await this.db.query<{ distance_meters: number }>(
      `SELECT ST_Distance(
         location,
         ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography
       ) AS distance_meters
       FROM places WHERE id = $1`,
      [input.placeId, input.lng, input.lat],
    );
    const distanceMeters = Math.round(Number(distRes.rows[0].distance_meters));

    // 7. Accuracy check (≤ 50m default)
    if (accuracyMeters > this.config.pilot.verificationMaxAccuracyM) {
      return recordAttempt({
        evidenceType: 'on_site_gps',
        status: 'not_verified',
        riskBand: 'low',
        failureReason: 'LOW_ACCURACY',
        challengeId: challengeValid.challengeId,
        distanceMeters,
        accuracyMeters,
        rawProofEnc,
      });
    }

    // 8. Venue-specific radius check (100m default)
    if (distanceMeters > Number(place.verification_radius_meters)) {
      return recordAttempt({
        evidenceType: 'on_site_gps',
        status: 'not_verified',
        riskBand: 'low',
        failureReason: 'OUTSIDE_VENUE_RADIUS',
        challengeId: challengeValid.challengeId,
        distanceMeters,
        accuracyMeters,
        rawProofEnc,
      });
    }

    // 9. Velocity & anomaly risk screening (routes to human review, never auto-bans)
    const velocityRes = await this.db.query<{ checks_last_hour: number }>(
      `SELECT COUNT(*)::int AS checks_last_hour
       FROM visits
       WHERE user_id = $1 AND created_at > NOW() - INTERVAL '1 hour'`,
      [userId],
    );
    const checksLastHour = velocityRes.rows[0]?.checks_last_hour ?? 0;

    // Check impossible-travel signal vs last verified visit at a different venue within 10 minutes
    const jumpRes = await this.db.query<{ jump_meters: number }>(
      `SELECT ST_Distance(p_prev.location, p_curr.location) AS jump_meters
       FROM visits v
       JOIN places p_prev ON p_prev.id = v.place_id
       JOIN places p_curr ON p_curr.id = $2
       WHERE v.user_id = $1
         AND v.place_id <> $2
         AND v.status = 'verified'
         AND v.verified_at > NOW() - INTERVAL '10 minutes'
       ORDER BY v.verified_at DESC
       LIMIT 1`,
      [userId, input.placeId],
    );
    const jumpMeters = jumpRes.rows[0] ? Number(jumpRes.rows[0].jump_meters) : 0;

    if (jumpMeters > 10_000 || checksLastHour >= 12) {
      await this.fraudService
        .recordAlert({
          alertType: jumpMeters > 10_000 ? 'impossible_travel' : 'high_velocity_checks',
          severity: 'high',
          userId,
          placeId: input.placeId,
          targetType: 'place',
          targetId: input.placeId,
          summary:
            jumpMeters > 10_000
              ? `Impossible travel signal: ${Math.round(jumpMeters)} m jump within 10 minutes.`
              : `High velocity visit checks: ${checksLastHour} checks in the last hour.`,
        })
        .catch(() => {});
      return recordAttempt({
        evidenceType: 'on_site_gps',
        status: 'pending_manual_review',
        riskBand: 'high',
        failureReason: jumpMeters > 10_000 ? 'IMPOSSIBLE_TRAVEL_SIGNAL' : 'HIGH_VELOCITY_CHECKS',
        challengeId: challengeValid.challengeId,
        distanceMeters,
        accuracyMeters,
        rawProofEnc,
      });
    }

    // 10. Check dense overlapping venue ambiguity (other venue significantly closer inside radius)
    const closerRes = await this.db.query<{ other_count: number }>(
      `SELECT COUNT(*)::int AS other_count
       FROM places
       WHERE status = 'active'
         AND id <> $1
         AND ST_Distance(location, ST_SetSRID(ST_MakePoint($3, $2), 4326)::geography) < GREATEST(0, $4 - 15)`,
      [input.placeId, input.lat, input.lng, distanceMeters],
    );
    if ((closerRes.rows[0]?.other_count ?? 0) > 0 && distanceMeters > 25) {
      return recordAttempt({
        evidenceType: 'on_site_gps',
        status: 'pending_manual_review',
        riskBand: 'medium',
        failureReason: 'AMBIGUOUS_VENUE',
        challengeId: challengeValid.challengeId,
        distanceMeters,
        accuracyMeters,
        rawProofEnc,
      });
    }

    // Clean verification — issue 7-day recent visit token bound to user & venue
    const verifiedAt = new Date();
    const expiresAt = new Date(
      verifiedAt.getTime() + this.config.pilot.recentVisitValidDays * 24 * 3600 * 1000,
    );

    return recordAttempt({
      evidenceType: 'on_site_gps',
      status: 'verified',
      riskBand: checksLastHour >= 6 ? 'medium' : 'low',
      failureReason: null,
      challengeId: challengeValid.challengeId,
      distanceMeters,
      accuracyMeters,
      rawProofEnc,
      verifiedAt,
      expiresAt,
    });
  }

  async listMyVisits(userId: string): Promise<VisitSummary[]> {
    const res = await this.db.query<VisitRow>(
      `SELECT v.id, v.user_id, v.place_id, p.name AS place_name, p.slug AS place_slug,
              v.evidence_type, v.status, v.risk_band, v.failure_reason,
              v.distance_meters, v.accuracy_meters, v.raw_proof_purged_at,
              v.verified_at, v.expires_at, v.created_at
       FROM visits v
       JOIN places p ON p.id = v.place_id
       WHERE v.user_id = $1
       ORDER BY v.created_at DESC
       LIMIT 50`,
      [userId],
    );
    return res.rows.map(mapVisitRow);
  }

  async purgeExpiredRawProofs(forceAll = false): Promise<{ purgedCount: number }> {
    const res = await this.db.query(
      forceAll
        ? `UPDATE visits
           SET raw_proof_enc = NULL, raw_proof_purged_at = NOW(), updated_at = NOW()
           WHERE raw_proof_enc IS NOT NULL AND raw_proof_purged_at IS NULL
           RETURNING id`
        : `UPDATE visits
           SET raw_proof_enc = NULL, raw_proof_purged_at = NOW(), updated_at = NOW()
           WHERE raw_proof_enc IS NOT NULL
             AND raw_proof_purged_at IS NULL
             AND raw_proof_expires_at <= NOW()
           RETURNING id`,
    );
    return { purgedCount: res.rowCount ?? 0 };
  }
}
