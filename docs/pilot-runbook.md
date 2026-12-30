# OpenReview Closed Pilot Operations Runbook (PRD Weeks 9–10)

> Target cohort: **200–500 invited users**, **10–20 partner venues**, compact pilot locality.

## 1. Pre-Pilot Go/No-Go Check
1. Complete every non-technical sign-off item in [compliance-checklist.md](./compliance-checklist.md).
2. Confirm `NODE_ENV=production` fails fast if any dev secret, wildcard CORS origin, or `<32`-char JWT secret is present (`apps/api/src/config/env.ts`).
3. Enforce **TOTP MFA** for all `admin` and `moderator` accounts (`/privacy` → Two-factor authentication).
4. Run backup drill:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\infra\backup-db.ps1
   ```
5. Verify `GET /api/v1/health` returns `status: "ok"` with `database: true`, `redis: true`, `objectStorage: true`.

## 2. Daily Moderator & Ops Routine
- **Moderation queue (`/admin` → Moderation):**
  - Triage **urgent reports** (`harassment`, `doxxing`, `threats`, `privacy_violation`) within **4 hours**.
  - Resolve **standard reports**, `pending_review` duplicate-text/media items, `pending_manual_review` visits, and redacted receipt proofs within **48 hours**.
  - Review **open appeals** neutrally; overturning restores content/rewards automatically.
- **Rewards & Reconciliation (`/admin` → Rewards & Ops):**
  - Confirm `Ledger reconciliation: Balanced` (`0` discrepancies).
  - Monitor `globalBudgetAllocatedPoints / globalBudgetMaxPoints` and `faceValueExposureInr`.
  - Check **Fraud & anomaly alerts** (`challenge_replay`, `impossible_travel`, `high_velocity_checks`, `duplicate_text`, `duplicate_media`).
- **Retention & Erasure Workers (automatic):**
  - Raw encrypted location proofs purge hourly after `24h` (manual trigger: `POST /api/v1/admin/moderation/purge-expired-proofs`).
  - Scheduled account deletions anonymize PII every `6h` after the 7-day grace period (manual trigger: `POST /api/v1/privacy/admin/process-deletions`).

## 3. Incident Playbook (Overspend / Abuse Spike)
1. **Immediate containment:** In `/admin` → Rewards & Ops, toggle **Pause earning** and/or **Pause redemptions** (audited immediately).
2. **Investigate:** Inspect `/admin` → Audit log and Fraud alerts for burst velocity, replay tokens, or partner voucher abuse.
3. **Remediate:** Reverse confirmed fraudulent reviews via `POST /api/v1/admin/rewards/reverse/:reviewId` (append-only offsetting entry).
4. **Verify:** Re-run Reconciliation; confirm `balanced: true` before resuming.

## 4. Weekly Pilot Scorecard Targets (PRD Page 9)
| Metric | Initial Target |
| --- | --- |
| Weekly approved verified reviews | ≥ 150 |
| 7-day contributor activation | ≥ 25% |
| Fraud reversal rate | < 2% |
| Week-4 contributor retention | ≥ 20% |
| Platform-funded cost / approved verified review | ≤ ₹5 (excl. fixed ops) |
| Partner continuation intent | ≥ 60% |
