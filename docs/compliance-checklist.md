# OpenReview Pre-Launch Compliance & Go/No-Go Checklist

> Draft checklist aligned with [OpenReview_PRD.docx](../OpenReview_PRD.docx) v0.1. Legal/expert sign-off is required before public launch.

## Technical Release Gates (Verified in Automated Tests)

- [x] **Denied location permission & missing consent** do not block browsing or unverified reviews (`phase2.e2e-spec.ts`).
- [x] **Negative-rating reward parity:** `1★` and `5★` verified reviews earn identical base points (`phase3.e2e-spec.ts`).
- [x] **Duplicate & replay protection:** Challenge nonces are single-use; active reviews are unique per `(user_id, place_id)`; redemption `Idempotency-Key` prevents double-debit; edits earn `0` extra points.
- [x] **Budget & cap enforcement:** Daily (`50`), monthly (`300`), 30-day place cooldown, pause switches, and global budget are enforced server-side.
- [x] **Atomic redemption & refunds:** Row locks prevent concurrent balance/inventory races; issuance failure triggers a single automatic `redemption_refund`.
- [x] **Reconciliation:** `GET /admin/rewards/reconciliation` verifies ledger balance, per-user sum, and offer budgets (`balanced: true`, `0` discrepancies).
- [x] **Immutability:** Triggers block `UPDATE`/`DELETE` on `audit_events` and `points_ledger`.
- [x] **Media & privacy safeguards:** EXIF/GPS metadata stripped via `sharp` before storage in private S3 bucket; raw location proofs AES-256-GCM encrypted with 24h auto-purge; analytics reject coordinate keys.
- [x] **Moderation & appeals:** Urgent triage SLA (4h) for harassment/doxxing/threats/privacy; 48h standard SLA; appeal overturn restores content.
- [x] **Merchant fairness:** Owners cannot edit/hide reviews, self-review for points, or target offers to high star ratings.

## Human / Legal Sign-Off Required Before Public Pilot

- [ ] **Brand, trademark & domain clearance** for "OpenReview" in India.
- [ ] **Pilot city/locality & category scope** approval (currently seeded with sample Indiranagar, Bengaluru data).
- [ ] **Indian privacy law review (DPDP Act)** — lawful basis, consent wording (EN/HI), data retention schedule, grievance officer contact, and breach notification runbook.
- [ ] **Consumer protection & advertising disclosures** — incentivized review disclosure format under Indian guidelines.
- [ ] **Age eligibility & safeguards** — confirm final `18+` redemption policy and controls for younger browsers.
- [ ] **Taxation, GST & voucher accounting** — treatment of platform-subsidized vs merchant-funded vouchers and breakage.
- [ ] **Partner contracts & funded budgets** — signed merchant agreements confirming hard voucher budgets and terms.
- [ ] **Map & venue-data licensing** — replace OSM public dev tiles with contracted production tile provider + verify venue catalog source rights.
- [ ] **Production secrets, TLS & admin MFA** — replace dev `.env` secrets, enforce admin MFA, enable automated DB backups & recovery drills.
- [ ] **App store policies** — verify Apple App Store / Google Play guidelines for location permissions, account deletion, UGC moderation, and non-cash reward terms.
