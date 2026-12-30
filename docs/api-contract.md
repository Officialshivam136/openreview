# OpenReview REST API Contract (`/api/v1`)

All endpoints return JSON. Protected endpoints accept `Authorization: Bearer <accessToken>`.

## Health & Analytics
- `GET /health` — API, PostgreSQL/PostGIS, Redis, and S3 bucket readiness.
- `POST /analytics/events` — Privacy-safe event ingestion (`discovery_view`, `place_open`, `verification_result`, `review_submitted`, `review_approved`, `points_credited`, `offer_redeemed`, `report_resolved`). Rejects coordinate keys (`400`).

## Auth & Identity (FR-01)
- `POST /auth/register` — Create consumer account (requires `acceptTerms: true`, `acceptPrivacy: true`).
- `POST /auth/login` — Authenticate; enforces `totpCode` when MFA enabled.
- `POST /auth/refresh` — Rotate refresh token.
- `POST /auth/logout` — Revoke refresh session.
- `GET /auth/me` · `PATCH /auth/me` — Read / update profile & locale (`en` | `hi`).
- `POST /auth/mfa/setup` · `POST /auth/mfa/enable` · `POST /auth/mfa/disable` — TOTP MFA management.

## Privacy & Data Governance (FR-01)
- `GET /privacy/consents` — Latest consent states, history, retention schedule, pending deletion.
- `POST /privacy/consents` — Record versioned consent (`location_verification`, `marketing_updates`, `age_18_plus`, `personalization`).
- `GET /privacy/export` — Downloadable JSON export (hashes, MFA secrets, and raw evidence excluded).
- `POST /privacy/deletion-requests` — Requires `confirmPhrase: "DELETE MY ACCOUNT"`; revokes refresh sessions.
- `DELETE /privacy/deletion-requests/current` — Cancel pending deletion before purge.

## Catalog & Discovery (FR-02)
- `GET /places?q&locality&category&priceBand&minRating&verifiedOnly&lat&lng&radius&sort&page&limit` — Guest-accessible PostGIS search.
- `GET /places/meta/summary` — Active category and locality counts.
- `GET /places/:idOrSlug` — Venue details (follows merged venue redirects transparently).

## Visit Verification & Expanded Proof (FR-03, FR-12)
- `POST /visits/challenge` — Issue one-time 5-minute nonce challenge.
- `POST /visits/check` — Foreground consent check (returns `verified`, `pending_manual_review`, or `not_verified`).
- `GET /visits/mine` — Contributor visit history (raw coordinates never returned).
- `POST /visits/qr-verify` — Verify visit via short-lived partner QR token (`partner_qr`).
- `POST /visits/receipt-proof` — Submit redacted receipt reference for private manual review.
- `GET /visits/receipt-proofs/mine` — Contributor receipt verification status.

## Media Safety
- `POST /media/presign` — Obtain S3 signed PUT URL (requires `consentNoPeopleOrPii: true`).
- `POST /media/:id/finalize` — Strip EXIF via `sharp`, deduplicate SHA-256, promote to private clean key.
- `POST /media/upload` — Direct multipart upload (≤ 5 MB) with magic-byte check, EXIF stripping, and SHA-256 check.
- `GET /media/:id/signed-url` — Short-lived signed GET URL (approved public; pending owner/staff only).

## Reviews, Drafts & Personalization (FR-04, FR-05, FR-11)
- `GET /places/:idOrSlug/reviews` — Published reviews with verification labels, day-bucketed dates, merchant replies, helpful counts.
- `GET /reviews/drafts` · `PUT /reviews/drafts/:placeId` · `DELETE /reviews/drafts/:placeId` — Resumable drafts.
- `POST /reviews` — Publish review (1 active per user/place; equal reward parity 1★–5★).
- `PATCH /reviews/:id` — Edit review (preserves immutable `review_history`; never earns again).
- `GET /reviews/:id/history` — Public revision history.
- `GET /reviews/mine` — Contributor activity & moderation status.
- `GET /saved-places` · `POST /saved-places/:placeId` · `DELETE /saved-places/:placeId` — Bookmarks.
- `POST /reviews/:reviewId/helpful` · `DELETE /reviews/:reviewId/helpful` — Helpful votes (self-voting forbidden).
- `GET /recommendations` — Opt-in category/locality picks (no precise coordinates).

## Reports, Moderation & Appeals (FR-08)
- `POST /reports` · `GET /reports/mine` — Report review, place, or photo (4h urgent / 48h standard SLA).
- `POST /appeals` · `GET /appeals/mine` — Appeal own moderation/verification decision.

## Rewards & Redemptions (FR-06, FR-07)
- `GET /offers` — Active public partner voucher catalog.
- `GET /wallet` — Balances, daily/monthly caps, immutable ledger statement, redemptions.
- `POST /redemptions` — Atomic redemption (accepts `Idempotency-Key` header; auto-refunds once on issuance failure).

## Merchant Portal (FR-09)
- `POST /places/:id/claim` · `GET /merchant/claims` — Submit / inspect venue ownership claims.
- `GET /merchant/places` · `GET /merchant/reviews` · `GET /merchant/insights` — Approved venue views.
- `POST /merchant/reviews/:id/reply` — Public owner reply.
- `GET /merchant/offers` · `POST /merchant/offers` · `PATCH /merchant/offers/:id` — Non-discriminatory offers (rating targeting rejected with `400`).
- `POST /merchant/redemptions/:id/validate` · `POST /merchant/redemptions/validate-code` — Single-use voucher redemption validation.
- `POST /merchant/places/:placeId/qr-token` · `GET /merchant/places/:placeId/qr-tokens` — Short-lived partner QR tokens.

## Admin & Ops (FR-10)
- `GET /admin/places` · `POST /admin/places` · `PATCH /admin/places/:id` — Venue CRUD.
- `GET /admin/places/duplicates` · `POST /admin/places/merge` — PostGIS + `pg_trgm` duplicate detection & transactional merge.
- `GET /admin/moderation/queue` · `POST /admin/moderation/:id/decision` — Unified moderation decisions + audit trail.
- `POST /admin/moderation/purge-expired-proofs` — Manual trigger for 24h raw location proof deletion.
- `GET /admin/proofs/receipts` · `POST /admin/proofs/receipts/:id/decision` — Private receipt review.
- `GET /admin/claims` · `POST /admin/claims/:id/decision` — Approve/reject venue claims.
- `GET /admin/rewards/controls` · `PATCH /admin/rewards/controls` — Pause switches, caps, cooldowns, budget.
- `POST /admin/rewards/settle` · `POST /admin/rewards/reverse/:reviewId` · `GET /admin/rewards/reconciliation` — Ledger ops & reconciliation.
- `GET /admin/fraud-alerts` · `POST /admin/fraud-alerts/:id/resolve` — Anomaly queue.
- `GET /admin/analytics/summary` · `GET /admin/audit-events` — Pilot scorecard & append-only audit log.
