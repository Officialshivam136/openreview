# OpenReview Architecture

> Modular monolith built from [OpenReview_PRD.docx](../OpenReview_PRD.docx) v0.1.

## System Topology

```mermaid
flowchart LR
  Mobile["Flutter App (apps/mobile)"] --> API["NestJS REST API (apps/api /api/v1)"]
  Web["Next.js 15 Web (apps/web)"] --> API
  API --> PG["PostgreSQL 16 + PostGIS 3.4"]
  API --> Redis["Redis 7 (rate limits & jobs)"]
  API --> S3["Private S3 Storage (SeaweedFS dev / S3 prod)"]
```

## Module Layout (`apps/api/src`)

| Module | Responsibility | PRD |
| --- | --- | --- |
| `auth` | Register/login (`scrypt`), rotating refresh tokens, RBAC, AES-256-GCM encrypted TOTP MFA | FR-01, FR-10 |
| `privacy` | Append-only versioned consents, JSON export, account deletion grace window & session revocation | FR-01 |
| `places` | Guest browse, PostGIS `ST_DWithin` / `ST_Distance`, trigram fuzzy search, canonical merged redirect | FR-02 |
| `visits` | One-time nonce challenge, foreground consent check, freshness/accuracy/radius/ambiguity/velocity screening, 24h encrypted raw proof retention cleanup | FR-03 |
| `media` | Presigned S3 upload + direct upload, `sharp` magic-byte check & EXIF/GPS stripping, SHA-256 duplicate photo flagging | FR-04, Safety |
| `reviews` | Resumable drafts, 1 active review per user/place, server-derived visit labels, equal `1★–5★` reward parity, immutable `review_history`, duplicate-text screening | FR-04, FR-05 |
| `moderation` | Reports (urgent 4h / standard 48h SLA), contributor appeals, audited decisions with auto-restore & reward credit/reversal hooks | FR-08 |
| `rewards` | Append-only double-entry `points_ledger`, daily/monthly caps, 30-day place cooldown, pause switches, hard budgets, settlement worker, atomic voucher redemptions, single auto-refund on issuance failure, mathematical reconciliation | FR-06, FR-07 |
| `merchant` | Venue ownership claims, review inbox, public replies (no edit/hide/suppress), strict non-discriminatory offers, single-use voucher validation, aggregate insights | FR-09 |
| `fraud` | Anomaly alerts (`duplicate_text`, `duplicate_media`, `impossible_travel`, `high_velocity_checks`, `challenge_replay`) + pilot scorecard | FR-10 |
| `personalization` | Saved places, helpful votes (no self-voting), opt-in category/locality recommendations (no precise coordinates) | FR-11 (P1) |
| `expanded-proof` | Short-lived partner QR visit tokens + private redacted receipt submissions with duplicate reference hash protection | FR-12 (P1) |
| `audit` / `analytics` | Append-only `audit_events` trigger + coordinate-free `analytics_events` | FR-10 |

## Key Technical Guarantees

1. **Append-only immutability:** PostgreSQL triggers block `UPDATE` and `DELETE` on both `audit_events` and `points_ledger`. Neither table carries `ON DELETE` FKs that would attempt updates on account/place/review deletion.
2. **Double-entry points accounting:** Settling `pending → available` appends a negative release on `pending` and positive credit on `available` inside one transaction — zero in-place row mutations.
3. **Concurrency safety:** Redemption transactions use `FOR UPDATE` locks on both `users` and `offers`, plus unique `idempotency_key` checks, eliminating double-debit and oversell races.
4. **Privacy by default:**
   - Exact contributor coordinates and check-in timestamps are never exposed in public responses.
   - Analytics Zod schemas reject `lat`/`lng`/`coords`/etc. keys.
   - Raw GPS proof is encrypted with AES-256-GCM and purged after 24 hours by a background cleanup timer.
   - Every uploaded photo is re-encoded with `sharp` without metadata to strip EXIF/GPS tags before landing in private object storage.
