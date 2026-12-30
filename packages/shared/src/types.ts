import type {
  AccountStatus,
  ConsentType,
  PlaceCategory,
  PlaceStatus,
  PriceBand,
  SupportedLocale,
  UserRole,
} from './constants';

export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: AccountStatus;
  preferredLocale: SupportedLocale;
  ageVerified18Plus: boolean;
  mfaEnabled: boolean;
  createdAt: string;
}

export interface ConsentRecord {
  id: string;
  consentType: ConsentType;
  version: string;
  granted: boolean;
  recordedAt: string;
}

export interface DeletionRequestSummary {
  id: string;
  status: 'requested' | 'processing' | 'completed' | 'cancelled';
  reason: string | null;
  requestedAt: string;
  scheduledPurgeAt: string;
}

export interface OpeningHours {
  summary: string;
  days?: Record<string, string>;
}

export interface PlaceSummary {
  id: string;
  slug: string;
  name: string;
  category: PlaceCategory;
  locality: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  priceBand: PriceBand;
  avgRating: number | null;
  reviewCount: number;
  verifiedReviewCount: number;
  recentReviewCount: number;
  distanceMeters: number | null;
  verificationRadiusMeters: number;
  status: PlaceStatus;
  source: string;
  openingHoursSummary: string | null;
  tags: string[];
  hasActiveOffer: boolean;
}

export interface PlaceDetail extends PlaceSummary {
  description: string | null;
  openingHours: OpeningHours | null;
  mergedIntoPlaceId: string | null;
  createdAt: string;
  updatedAt: string;
  recentReviews: PublicReview[];
}

export interface VisitChallengeResponse {
  challengeId: string;
  nonce: string;
  expiresAt: string;
  verificationRadiusMeters: number;
  maxAccuracyMeters: number;
  maxFixAgeSeconds: number;
}

export interface VisitSummary {
  id: string;
  placeId: string;
  placeName?: string;
  placeSlug?: string;
  evidenceType: 'on_site_gps' | 'partner_qr' | 'receipt' | 'none';
  status: 'verified' | 'pending_manual_review' | 'not_verified' | 'rejected';
  riskBand: 'low' | 'medium' | 'high';
  failureReason: string | null;
  distanceMeters: number | null;
  accuracyMeters: number | null;
  verifiedAt: string | null;
  expiresAt: string | null;
  rawProofPurged: boolean;
  createdAt: string;
}

export interface CategoryRatings {
  food?: number;
  ambience?: number;
  value?: number;
  hygiene?: number;
}

export interface ReviewMediaPublic {
  id: string;
  mimeType: string;
  width: number | null;
  height: number | null;
  moderationStatus: 'awaiting_upload' | 'pending_review' | 'approved' | 'rejected';
  url: string | null;
  exifStripped: boolean;
  duplicateWarning: boolean;
}

export interface PublicReview {
  id: string;
  placeId: string;
  authorDisplayName: string;
  stars: number;
  categoryRatings: CategoryRatings | null;
  text: string;
  /** Approximate visit date (YYYY-MM-DD) — never exact check-in timestamp. */
  visitDate: string | null;
  verificationLabel: 'verified_recent' | 'verified' | 'pending_verification' | 'unverified';
  disclosureType: 'none' | 'staff_or_owner' | 'free_item' | 'invited_tasting' | 'other_conflict';
  disclosureNote: string | null;
  incentiveStatus: string;
  isEdited: boolean;
  editCount: number;
  /** Day-bucketed publication date (YYYY-MM-DD) to reduce re-identification risk. */
  publishedDate: string;
  media: ReviewMediaPublic[];
  merchantReply?: {
    body: string;
    updatedDate: string;
  } | null;
  helpfulCount?: number;
  viewerVotedHelpful?: boolean;
  isOwnReview?: boolean;
}

export interface MyReviewSummary extends PublicReview {
  placeName: string;
  placeSlug: string;
  status: 'published' | 'pending_review' | 'hidden' | 'removed' | 'deleted';
  moderationReason: string | null;
  riskFlags: string[];
  visitId: string | null;
}

export interface ReviewDraft {
  id: string;
  placeId: string;
  stars: number | null;
  categoryRatings: CategoryRatings | null;
  text: string;
  visitDate: string | null;
  visitId: string | null;
  disclosureType: 'none' | 'staff_or_owner' | 'free_item' | 'invited_tasting' | 'other_conflict';
  disclosureNote: string | null;
  updatedAt: string;
}

export interface ReportSummary {
  id: string;
  targetType: 'review' | 'place' | 'media';
  targetId: string;
  reasonCode: string;
  details: string | null;
  priority: 'normal' | 'urgent';
  status: 'open' | 'in_review' | 'resolved_action' | 'dismissed';
  slaDueAt: string;
  resolutionReason: string | null;
  createdAt: string;
}

export interface AppealSummary {
  id: string;
  targetType: 'review' | 'visit' | 'media';
  targetId: string;
  explanation: string;
  status: 'open' | 'upheld' | 'overturned';
  decisionReason: string | null;
  createdAt: string;
  decidedAt: string | null;
}

// --- Phase 3 Types (FR-06, FR-07, FR-09, FR-10) ---

export interface OfferSummary {
  id: string;
  placeId: string | null;
  placeName: string | null;
  placeSlug: string | null;
  title: string;
  description: string;
  terms: string;
  fundingSource: 'merchant_funded' | 'platform_pilot';
  costPoints: number;
  faceValueInr: number;
  inventoryTotal: number;
  inventoryRemaining: number;
  status: 'active' | 'paused' | 'exhausted' | 'expired';
  expiresAt: string;
}

export interface RedemptionSummary {
  id: string;
  offerId: string;
  offerTitle: string;
  placeName: string | null;
  costPoints: number;
  status: 'issued' | 'redeemed' | 'failed_refunded' | 'expired';
  voucherCode: string | null;
  codeLast4: string | null;
  failureReason: string | null;
  expiresAt: string;
  validatedAt: string | null;
  createdAt: string;
}

export interface LedgerEntrySummary {
  id: string;
  eventType: string;
  amount: number;
  state: 'pending' | 'available';
  reviewId: string | null;
  redemptionId: string | null;
  note: string | null;
  settleAfter: string | null;
  createdAt: string;
}

export interface WalletResponse {
  availableBalance: number;
  pendingBalance: number;
  lifetimeEarned: number;
  lifetimeRedeemed: number;
  lifetimeReversed: number;
  dailyEarned: number;
  dailyCap: number;
  monthlyEarned: number;
  monthlyCap: number;
  ageVerified18Plus: boolean;
  rewardsPaused: boolean;
  redemptionsPaused: boolean;
  pointValueInr: number;
  ledger: LedgerEntrySummary[];
  redemptions: RedemptionSummary[];
}

export interface ProgramControls {
  rewardsPaused: boolean;
  redemptionsPaused: boolean;
  pointsVerifiedReview: number;
  pointsPhotoBonus: number;
  dailyCapPoints: number;
  monthlyCapPoints: number;
  settlementDelayHours: number;
  repeatPlaceCooldownDays: number;
  minRewardAgeYears: number;
  pointValueInr: number;
  globalBudgetMaxPoints: number;
  globalBudgetAllocatedPoints: number;
}

export interface MerchantClaimSummary {
  id: string;
  placeId: string;
  placeName: string;
  placeSlug: string;
  businessName: string;
  contactPhone: string | null;
  evidenceNote: string;
  status: 'pending' | 'approved' | 'rejected';
  decisionReason: string | null;
  createdAt: string;
}

export interface MerchantInsights {
  approvedPlacesCount: number;
  totalPublishedReviews: number;
  verifiedReviewsCount: number;
  recent30DaysReviews: number;
  avgRating: number | null;
  ratingDistribution: Record<'1' | '2' | '3' | '4' | '5', number>;
  activeOffersCount: number;
  vouchersIssued: number;
  vouchersRedeemed: number;
}

export interface PaginatedResult<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface AuthTokenResponse {
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
  user: PublicUser;
}

export interface DuplicateCandidateGroup {
  primaryPlace: PlaceSummary;
  duplicatePlace: PlaceSummary;
  distanceMeters: number;
  nameSimilarity: number;
}
