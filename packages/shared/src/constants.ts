export const USER_ROLES = ['consumer', 'merchant', 'moderator', 'admin'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const ACCOUNT_STATUSES = ['active', 'deletion_pending', 'deleted', 'suspended'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const SUPPORTED_LOCALES = ['en', 'hi'] as const;
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

export const PLACE_CATEGORIES = ['restaurant', 'cafe', 'street_food', 'attraction'] as const;
export type PlaceCategory = (typeof PLACE_CATEGORIES)[number];

export const PLACE_STATUSES = ['active', 'inactive', 'merged', 'pending_review'] as const;
export type PlaceStatus = (typeof PLACE_STATUSES)[number];

export const PRICE_BANDS = [1, 2, 3, 4] as const;
export type PriceBand = (typeof PRICE_BANDS)[number];

export const CONSENT_TYPES = [
  'terms',
  'privacy',
  'location_verification',
  'marketing_updates',
  'age_18_plus',
  'personalization',
] as const;
export type ConsentType = (typeof CONSENT_TYPES)[number];

export const ANALYTICS_EVENTS = [
  'discovery_view',
  'place_open',
  'verification_result',
  'review_submitted',
  'review_approved',
  'points_credited',
  'offer_redeemed',
  'report_resolved',
] as const;
export type AnalyticsEventName = (typeof ANALYTICS_EVENTS)[number];

/** Configurable pilot defaults from OpenReview PRD v0.1 (hypotheses, not final policy). */
export const PILOT_DEFAULTS = {
  city: 'Bengaluru',
  locality: 'Indiranagar',
  centerLat: 12.9719,
  centerLng: 77.6412,
  defaultSearchRadiusMeters: 3000,
  maxSearchRadiusMeters: 25000,
  verificationRadiusMeters: 100,
  verificationMaxAccuracyMeters: 50,
  verificationMaxFixAgeSeconds: 60,
  recentPostWindowMinutes: 120,
  recentVisitValidDays: 7,
  rawProofRetentionHours: 24,
  pointsVerifiedReview: 20,
  pointsPhotoBonus: 5,
  pointsDailyCap: 50,
  pointsMonthlyCap: 300,
  minRewardAgeYears: 18,
  currentPolicyVersion: '0.1',
} as const;

export const PRICE_BAND_LABELS: Record<PriceBand, string> = {
  1: '₹',
  2: '₹₹',
  3: '₹₹₹',
  4: '₹₹₹₹',
};

export const VISIT_STATUSES = [
  'verified',
  'pending_manual_review',
  'not_verified',
  'rejected',
] as const;
export type VisitStatus = (typeof VISIT_STATUSES)[number];

export const VERIFICATION_LABELS = [
  'verified_recent',
  'verified',
  'pending_verification',
  'unverified',
] as const;
export type VerificationLabel = (typeof VERIFICATION_LABELS)[number];

export const DISCLOSURE_TYPES = [
  'none',
  'staff_or_owner',
  'free_item',
  'invited_tasting',
  'other_conflict',
] as const;
export type DisclosureType = (typeof DISCLOSURE_TYPES)[number];

export const REVIEW_STATUSES = [
  'published',
  'pending_review',
  'hidden',
  'removed',
  'deleted',
] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export const REPORT_TARGET_TYPES = ['review', 'place', 'media'] as const;
export type ReportTargetType = (typeof REPORT_TARGET_TYPES)[number];

export const REPORT_REASON_CODES = [
  'harassment',
  'doxxing',
  'spam',
  'fabricated',
  'threats',
  'privacy_violation',
  'conflict_undisclosed',
  'inappropriate_photo',
  'other',
] as const;
export type ReportReasonCode = (typeof REPORT_REASON_CODES)[number];

export const APPEAL_TARGET_TYPES = ['review', 'visit', 'media'] as const;
export type AppealTargetType = (typeof APPEAL_TARGET_TYPES)[number];

export const MEDIA_ALLOWED_MIMES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type MediaAllowedMime = (typeof MEDIA_ALLOWED_MIMES)[number];

export const MAX_MEDIA_BYTES = 5 * 1024 * 1024;
export const MAX_PHOTOS_PER_REVIEW = 3;
