# OpenReview

Location-aware, privacy-first consumer review platform built from [OpenReview_PRD.docx](./OpenReview_PRD.docx) (v0.1 draft).

> **Equal rewards for honest opinions.** Rewards are never tied to positive star ratings, never cashed out, and exact contributor coordinates or check-in timestamps are never published.

## Architecture (Modular Monolith)

| Workspace | Stack | Purpose |
| --- | --- | --- |
| `packages/shared` | TypeScript + Zod | Shared domain constants, types, validation schemas, and EN/HI UI dictionaries |
| `apps/api` | NestJS + PostgreSQL/PostGIS + Redis + S3 | REST API (`/api/v1`), migrations, pilot seed, auth/MFA, privacy, catalog, admin, analytics |
| `apps/web` | Next.js 15 + Tailwind CSS + Leaflet | Responsive discovery (List/Map), place detail, auth, privacy/MFA/deletion controls, admin foundation |
| `apps/mobile` *(Phase 4)* | Flutter | Mobile-first Android/iOS app |
| `infra/docker-compose.yml` | PostGIS 16 + Redis 7 + SeaweedFS S3 | Local dev infrastructure |

## Phase Roadmap (All Phases Complete)

- **Phase 1 (PRD Weeks 3–4):** Foundation, Identity/RBAC/TOTP MFA, Consent/Export/Deletion (FR-01), PostGIS Place Catalog & Discovery with admin duplicate merge (FR-02), append-only audit log, coordinate-free analytics, EN/HI Next.js web foundation, and 55 seeded pilot venues in Indiranagar, Bengaluru.
- **Phase 2 (PRD Weeks 5–6):** Consent-based foreground visit verification (FR-03), encrypted 24h raw proof retention cleanup, review composer + drafts + edit history (FR-04/05), signed S3 media uploads + EXIF stripping (`sharp`), reporting/moderation/appeals (FR-08).
- **Phase 3 (PRD Weeks 7–8):** Immutable double-entry points ledger & settlement worker (FR-06), atomic voucher redemptions & failure refunds (FR-07), merchant portal (FR-09), fraud alerts/reconciliation/budget controls (FR-10), and 3 seeded pilot voucher offers.
- **Phase 4 (P1 + Mobile + Docs):** Saved places, helpful votes, opt-in category/locality recommendations (FR-11), short-lived partner QR & redacted receipt verification (FR-12), Flutter consumer mobile app (`apps/mobile`), and technical documentation under `docs/`.

## Documentation

- [Architecture & Technical Guarantees](./docs/architecture.md)
- [REST API Contract (`/api/v1`)](./docs/api-contract.md)
- [Pre-Launch Compliance & Go/No-Go Checklist](./docs/compliance-checklist.md)

## Local Development

1. Copy `.env.example` to `.env` and adjust secrets for non-dev environments.
2. Start PostgreSQL+PostGIS, Redis, and S3-compatible object storage:
   ```powershell
   pnpm.cmd infra:up
   ```
3. Install dependencies, build shared package, migrate, and seed:
   ```powershell
   pnpm.cmd install
   pnpm.cmd build:shared
   pnpm.cmd db:migrate
   pnpm.cmd db:seed
   ```
4. Run API (port `4000`) and Web (port `3001`):
   ```powershell
   pnpm.cmd dev:api
   pnpm.cmd dev:web
   ```
5. Run tests & typechecks:
   ```powershell
   pnpm.cmd typecheck
   pnpm.cmd test:api
   pnpm.cmd test:e2e
   pnpm.cmd build
   ```

> **Note:** On Windows PowerShell with script execution restricted, invoke `pnpm.cmd` instead of `pnpm`.

## Seeded Dev Accounts (Local Only)

- `admin@openreview.local` / `AdminPassword!123`
- `moderator@openreview.local` / `ModPassword!123`
- `merchant@openreview.local` / `MerchantPassword!123`
- `explorer@openreview.local` / `ExplorerPassword!123`
