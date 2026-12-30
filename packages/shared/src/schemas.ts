import { z } from 'zod';
import {
  ANALYTICS_EVENTS,
  APPEAL_TARGET_TYPES,
  CONSENT_TYPES,
  DISCLOSURE_TYPES,
  MAX_MEDIA_BYTES,
  MAX_PHOTOS_PER_REVIEW,
  MEDIA_ALLOWED_MIMES,
  PLACE_CATEGORIES,
  PLACE_STATUSES,
  REPORT_REASON_CODES,
  REPORT_TARGET_TYPES,
  SUPPORTED_LOCALES,
} from './constants';

export const registerSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(128),
  displayName: z.string().trim().min(2).max(60),
  preferredLocale: z.enum(SUPPORTED_LOCALES).default('en'),
  acceptTerms: z.literal(true, {
    errorMap: () => ({ message: 'You must accept the terms of service to create an account.' }),
  }),
  acceptPrivacy: z.literal(true, {
    errorMap: () => ({ message: 'You must accept the privacy notice to create an account.' }),
  }),
  confirmAge18Plus: z.boolean().default(false),
});

export const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128),
  totpCode: z.string().trim().regex(/^\d{6}$/).optional(),
});

export const refreshTokenSchema = z.object({
  refreshToken: z.string().min(20),
});

export const updateProfileSchema = z.object({
  displayName: z.string().trim().min(2).max(60).optional(),
  preferredLocale: z.enum(SUPPORTED_LOCALES).optional(),
});

export const consentUpdateSchema = z.object({
  consentType: z.enum(CONSENT_TYPES),
  granted: z.boolean(),
  version: z.string().trim().min(1).max(20).optional(),
});

export const deletionRequestSchema = z.object({
  reason: z.string().trim().max(500).optional(),
  confirmPhrase: z.literal('DELETE MY ACCOUNT'),
});

export const mfaVerifySchema = z.object({
  totpCode: z.string().trim().regex(/^\d{6}$/),
});

export const listPlacesQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  locality: z.string().trim().max(100).optional(),
  category: z.enum(PLACE_CATEGORIES).optional(),
  priceBand: z.coerce.number().int().min(1).max(4).optional(),
  minRating: z.coerce.number().min(1).max(5).optional(),
  verifiedOnly: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .transform((v) => v === true || v === 'true')
    .optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  radius: z.coerce.number().min(100).max(25000).optional(),
  sort: z.enum(['relevance', 'distance', 'rating', 'recent']).default('relevance'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(24),
  includeInactive: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .transform((v) => v === true || v === 'true')
    .optional(),
});

export const createPlaceSchema = z.object({
  name: z.string().trim().min(2).max(120),
  category: z.enum(PLACE_CATEGORIES),
  locality: z.string().trim().min(2).max(80),
  city: z.string().trim().min(2).max(80),
  address: z.string().trim().min(5).max(300),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  priceBand: z.number().int().min(1).max(4),
  description: z.string().trim().max(1000).optional(),
  openingHoursSummary: z.string().trim().max(120).optional(),
  verificationRadiusMeters: z.number().int().min(25).max(500).default(100),
  source: z.string().trim().min(2).max(60).default('admin_curated'),
  tags: z.array(z.string().trim().min(1).max(32)).max(12).default([]),
});

export const updatePlaceSchema = createPlaceSchema
  .partial()
  .extend({
    status: z.enum(PLACE_STATUSES).optional(),
  });

export const mergePlacesSchema = z
  .object({
    primaryPlaceId: z.string().uuid(),
    duplicatePlaceId: z.string().uuid(),
    reason: z.string().trim().min(5).max(500),
  })
  .refine((data) => data.primaryPlaceId !== data.duplicatePlaceId, {
    message: 'Primary and duplicate place IDs must be different.',
    path: ['duplicatePlaceId'],
  });

/** Strict analytics payload — forbids precise coordinate fields per PRD privacy rules. */
export const analyticsEventSchema = z
  .object({
    eventName: z.enum(ANALYTICS_EVENTS),
    locality: z.string().trim().max(80).optional(),
    placeId: z.string().uuid().optional(),
    category: z.enum(PLACE_CATEGORIES).optional(),
    metadata: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).default({}),
  })
  .superRefine((val, ctx) => {
    const forbiddenKeys = ['lat', 'lng', 'lon', 'latitude', 'longitude', 'coords', 'coordinates', 'gps'];
    for (const key of Object.keys(val.metadata)) {
      if (forbiddenKeys.includes(key.toLowerCase())) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Forbidden coordinate key "${key}" in analytics metadata.`,
          path: ['metadata', key],
        });
      }
    }
  });

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type ConsentUpdateInput = z.infer<typeof consentUpdateSchema>;
export type DeletionRequestInput = z.infer<typeof deletionRequestSchema>;
export type ListPlacesQuery = z.infer<typeof listPlacesQuerySchema>;
export type CreatePlaceInput = z.infer<typeof createPlaceSchema>;
export type UpdatePlaceInput = z.infer<typeof updatePlaceSchema>;
export type MergePlacesInput = z.infer<typeof mergePlacesSchema>;
export type AnalyticsEventInput = z.infer<typeof analyticsEventSchema>;

// --- Phase 2 Schemas (FR-03, FR-04, FR-05, FR-08) ---

export const visitChallengeSchema = z.object({
  placeId: z.string().uuid(),
});

export const visitCheckSchema = z.object({
  placeId: z.string().uuid(),
  challengeId: z.string().uuid().optional(),
  nonce: z.string().min(16).max(128).optional(),
  permissionStatus: z.enum(['granted', 'denied']).default('granted'),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  accuracyMeters: z.number().min(0).max(50000).optional(),
  fixCapturedAt: z.string().datetime().optional(),
});

export const categoryRatingsSchema = z
  .object({
    food: z.number().int().min(1).max(5).optional(),
    ambience: z.number().int().min(1).max(5).optional(),
    value: z.number().int().min(1).max(5).optional(),
    hygiene: z.number().int().min(1).max(5).optional(),
  })
  .optional();

export const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format.');

export const upsertDraftSchema = z.object({
  stars: z.number().int().min(1).max(5).nullable().optional(),
  categoryRatings: categoryRatingsSchema.nullable(),
  text: z.string().max(2000).default(''),
  visitDate: dateOnlySchema.nullable().optional(),
  visitId: z.string().uuid().nullable().optional(),
  disclosureType: z.enum(DISCLOSURE_TYPES).default('none'),
  disclosureNote: z.string().trim().max(300).nullable().optional(),
});

export const createReviewSchema = z.object({
  placeId: z.string().uuid(),
  visitId: z.string().uuid().optional(),
  stars: z.number().int().min(1).max(5),
  categoryRatings: categoryRatingsSchema,
  text: z.string().trim().min(15, 'Share at least 15 characters about your experience.').max(2000),
  visitDate: dateOnlySchema.optional(),
  disclosureType: z.enum(DISCLOSURE_TYPES).default('none'),
  disclosureNote: z.string().trim().max(300).optional(),
  mediaIds: z.array(z.string().uuid()).max(MAX_PHOTOS_PER_REVIEW).default([]),
});

export const updateReviewSchema = z.object({
  stars: z.number().int().min(1).max(5),
  categoryRatings: categoryRatingsSchema,
  text: z.string().trim().min(15, 'Share at least 15 characters about your experience.').max(2000),
  disclosureType: z.enum(DISCLOSURE_TYPES).optional(),
  disclosureNote: z.string().trim().max(300).nullable().optional(),
  mediaIds: z.array(z.string().uuid()).max(MAX_PHOTOS_PER_REVIEW).optional(),
});

export const presignMediaSchema = z.object({
  placeId: z.string().uuid(),
  mimeType: z.enum(MEDIA_ALLOWED_MIMES),
  sizeBytes: z.number().int().min(100).max(MAX_MEDIA_BYTES),
  consentNoPeopleOrPii: z.literal(true, {
    errorMap: () => ({
      message: 'Confirm the photo avoids identifiable bystanders and personal/payment receipt details.',
    }),
  }),
});

export const createReportSchema = z.object({
  targetType: z.enum(REPORT_TARGET_TYPES),
  targetId: z.string().uuid(),
  reasonCode: z.enum(REPORT_REASON_CODES),
  details: z.string().trim().max(1000).optional(),
});

export const createAppealSchema = z.object({
  targetType: z.enum(APPEAL_TARGET_TYPES),
  targetId: z.string().uuid(),
  explanation: z.string().trim().min(15).max(1000),
});

export const moderationDecisionSchema = z.object({
  targetType: z.enum(['review', 'visit', 'media', 'report', 'appeal']),
  decision: z.enum([
    'approve',
    'hide',
    'remove',
    'restore',
    'verify',
    'reject',
    'dismiss',
    'action_taken',
    'uphold',
    'overturn',
  ]),
  reason: z.string().trim().min(5).max(600),
});

export type VisitChallengeInput = z.infer<typeof visitChallengeSchema>;
export type VisitCheckInput = z.infer<typeof visitCheckSchema>;
export type UpsertDraftInput = z.infer<typeof upsertDraftSchema>;
export type CreateReviewInput = z.infer<typeof createReviewSchema>;
export type UpdateReviewInput = z.infer<typeof updateReviewSchema>;
export type PresignMediaInput = z.infer<typeof presignMediaSchema>;
export type CreateReportInput = z.infer<typeof createReportSchema>;
export type CreateAppealInput = z.infer<typeof createAppealSchema>;
export type ModerationDecisionInput = z.infer<typeof moderationDecisionSchema>;

// --- Phase 3 Schemas (FR-06, FR-07, FR-09, FR-10) ---

export const redeemOfferSchema = z.object({
  offerId: z.string().uuid(),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
  simulateIssuanceFailure: z.boolean().optional(),
});

export const createClaimSchema = z.object({
  businessName: z.string().trim().min(2).max(120),
  contactPhone: z.string().trim().max(24).optional(),
  evidenceNote: z.string().trim().min(10).max(600),
});

export const decideClaimSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  reason: z.string().trim().min(5).max(500),
});

export const merchantReplySchema = z.object({
  body: z.string().trim().min(5).max(1000),
});

/** Strict offer schema — rejects any positive-rating targeting fields per PRD FR-09! */
export const createOfferSchema = z
  .object({
    placeId: z.string().uuid(),
    title: z.string().trim().min(4).max(100),
    description: z.string().trim().min(10).max(500),
    terms: z.string().trim().min(10).max(600),
    costPoints: z.number().int().min(10).max(10000),
    faceValueInr: z.number().min(5).max(5000),
    inventoryTotal: z.number().int().min(1).max(10000),
    budgetMaxPoints: z.number().int().min(10).max(1000000).optional(),
    expiresAt: z.string().datetime(),
  })
  .strict();

export const updateOfferSchema = z
  .object({
    title: z.string().trim().min(4).max(100).optional(),
    description: z.string().trim().min(10).max(500).optional(),
    terms: z.string().trim().min(10).max(600).optional(),
    status: z.enum(['active', 'paused']).optional(),
  })
  .strict();

export const validateVoucherCodeSchema = z.object({
  code: z.string().trim().min(6).max(40),
});

export const updateProgramControlsSchema = z.object({
  rewardsPaused: z.boolean().optional(),
  redemptionsPaused: z.boolean().optional(),
  pointsVerifiedReview: z.number().int().min(0).max(500).optional(),
  pointsPhotoBonus: z.number().int().min(0).max(200).optional(),
  dailyCapPoints: z.number().int().min(0).max(2000).optional(),
  monthlyCapPoints: z.number().int().min(0).max(20000).optional(),
  settlementDelayHours: z.number().int().min(0).max(168).optional(),
  repeatPlaceCooldownDays: z.number().int().min(0).max(365).optional(),
  pointValueInr: z.number().min(0).max(100).optional(),
  globalBudgetMaxPoints: z.number().int().min(0).max(10000000).optional(),
});

export const resolveFraudAlertSchema = z.object({
  status: z.enum(['reviewed', 'dismissed', 'actioned']),
  resolutionNote: z.string().trim().min(5).max(500),
});

export type RedeemOfferInput = z.infer<typeof redeemOfferSchema>;
export type CreateClaimInput = z.infer<typeof createClaimSchema>;
export type DecideClaimInput = z.infer<typeof decideClaimSchema>;
export type MerchantReplyInput = z.infer<typeof merchantReplySchema>;
export type CreateOfferInput = z.infer<typeof createOfferSchema>;
export type UpdateOfferInput = z.infer<typeof updateOfferSchema>;
export type UpdateProgramControlsInput = z.infer<typeof updateProgramControlsSchema>;
export type ResolveFraudAlertInput = z.infer<typeof resolveFraudAlertSchema>;

// --- Phase 4 Schemas (P1: FR-11 Personalization, FR-12 Expanded Proof) ---

export const createPartnerQrSchema = z.object({
  label: z.string().trim().max(80).optional(),
  ttlMinutes: z.number().int().min(5).max(1440).default(120),
  maxUses: z.number().int().min(1).max(1000).default(50),
});

export const verifyQrVisitSchema = z.object({
  placeId: z.string().uuid(),
  qrToken: z.string().trim().min(12).max(128),
});

export const submitReceiptProofSchema = z.object({
  placeId: z.string().uuid(),
  mediaId: z.string().uuid().optional(),
  receiptReference: z.string().trim().min(4).max(80),
  receiptDate: dateOnlySchema,
  notes: z.string().trim().max(400).optional(),
  consentRedactedPii: z.literal(true, {
    errorMap: () => ({
      message: 'Confirm personal, phone, card, and UPI details are redacted before submitting a receipt.',
    }),
  }),
});

export const decideReceiptSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  reason: z.string().trim().min(5).max(500),
});

export type CreatePartnerQrInput = z.infer<typeof createPartnerQrSchema>;
export type VerifyQrVisitInput = z.infer<typeof verifyQrVisitSchema>;
export type SubmitReceiptProofInput = z.infer<typeof submitReceiptProofSchema>;
export type DecideReceiptInput = z.infer<typeof decideReceiptSchema>;
