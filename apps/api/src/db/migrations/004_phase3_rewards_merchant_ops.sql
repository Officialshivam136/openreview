-- Phase 3: Immutable Points Ledger (FR-06), Offers & Voucher Redemptions (FR-07),
-- Merchant Claims/Replies (FR-09), Budget Controls & Fraud Alerts (FR-10)

-- 1. Singleton configurable reward program controls & hard global budget
CREATE TABLE IF NOT EXISTS program_controls (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  rewards_paused BOOLEAN NOT NULL DEFAULT FALSE,
  redemptions_paused BOOLEAN NOT NULL DEFAULT FALSE,
  points_verified_review INTEGER NOT NULL DEFAULT 20 CHECK (points_verified_review >= 0),
  points_photo_bonus INTEGER NOT NULL DEFAULT 5 CHECK (points_photo_bonus >= 0),
  daily_cap_points INTEGER NOT NULL DEFAULT 50 CHECK (daily_cap_points >= 0),
  monthly_cap_points INTEGER NOT NULL DEFAULT 300 CHECK (monthly_cap_points >= 0),
  settlement_delay_hours INTEGER NOT NULL DEFAULT 24 CHECK (settlement_delay_hours >= 0),
  repeat_place_cooldown_days INTEGER NOT NULL DEFAULT 30 CHECK (repeat_place_cooldown_days >= 0),
  min_reward_age_years INTEGER NOT NULL DEFAULT 18 CHECK (min_reward_age_years >= 13),
  point_value_inr NUMERIC(6,2) NOT NULL DEFAULT 0.25 CHECK (point_value_inr >= 0),
  global_budget_max_points INTEGER NOT NULL DEFAULT 100000 CHECK (global_budget_max_points >= 0),
  global_budget_allocated_points INTEGER NOT NULL DEFAULT 0 CHECK (global_budget_allocated_points >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO program_controls (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- 2. Immutable append-only points ledger (FR-06)
-- Double-entry model: moving pending -> available inserts (-pending, +available) so rows never mutate!
CREATE TABLE IF NOT EXISTS points_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL CHECK (
    event_type IN (
      'review_pending',
      'photo_bonus_pending',
      'pending_released',
      'review_available',
      'photo_bonus_available',
      'review_reversed',
      'photo_bonus_reversed',
      'redemption_debit',
      'redemption_refund',
      'admin_adjustment'
    )
  ),
  amount INTEGER NOT NULL CHECK (amount <> 0),
  state TEXT NOT NULL CHECK (state IN ('pending', 'available')),
  review_id UUID REFERENCES reviews(id) ON DELETE SET NULL,
  place_id UUID REFERENCES places(id) ON DELETE SET NULL,
  redemption_id UUID,
  idempotency_key TEXT NOT NULL UNIQUE,
  note TEXT,
  settle_after TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_points_ledger_user_state ON points_ledger (user_id, state, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_points_ledger_review ON points_ledger (review_id) WHERE review_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_points_ledger_pending_settle
  ON points_ledger (settle_after)
  WHERE state = 'pending' AND settle_after IS NOT NULL;

CREATE OR REPLACE FUNCTION prevent_points_ledger_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'points_ledger is append-only and cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_points_ledger_immutable ON points_ledger;
CREATE TRIGGER trg_points_ledger_immutable
  BEFORE UPDATE OR DELETE ON points_ledger
  FOR EACH ROW
  EXECUTE FUNCTION prevent_points_ledger_mutation();

-- 3. Merchant venue ownership claims (FR-09)
CREATE TABLE IF NOT EXISTS place_claims (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  place_id UUID NOT NULL REFERENCES places(id) ON DELETE CASCADE,
  merchant_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  business_name TEXT NOT NULL,
  contact_phone TEXT,
  evidence_note TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  decision_reason TEXT,
  decided_by UUID,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_place_claims_one_open
  ON place_claims (place_id, merchant_user_id)
  WHERE status IN ('pending', 'approved');

CREATE INDEX IF NOT EXISTS idx_place_claims_status ON place_claims (status, created_at ASC);

-- 4. Public merchant replies to reviews (FR-09: cannot edit or suppress reviews)
CREATE TABLE IF NOT EXISTS review_replies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id UUID NOT NULL UNIQUE REFERENCES reviews(id) ON DELETE CASCADE,
  place_id UUID NOT NULL REFERENCES places(id) ON DELETE CASCADE,
  merchant_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Partner offers & hard campaign budgets (FR-07, FR-09)
CREATE TABLE IF NOT EXISTS offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  place_id UUID REFERENCES places(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  terms TEXT NOT NULL,
  funding_source TEXT NOT NULL DEFAULT 'merchant_funded' CHECK (
    funding_source IN ('merchant_funded', 'platform_pilot')
  ),
  cost_points INTEGER NOT NULL CHECK (cost_points > 0),
  face_value_inr NUMERIC(8,2) NOT NULL CHECK (face_value_inr > 0),
  inventory_total INTEGER NOT NULL CHECK (inventory_total > 0),
  inventory_remaining INTEGER NOT NULL CHECK (inventory_remaining >= 0 AND inventory_remaining <= inventory_total),
  budget_max_points INTEGER NOT NULL CHECK (budget_max_points > 0),
  budget_spent_points INTEGER NOT NULL DEFAULT 0 CHECK (budget_spent_points >= 0 AND budget_spent_points <= budget_max_points),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'exhausted', 'expired')),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_offers_active ON offers (status, expires_at);
CREATE INDEX IF NOT EXISTS idx_offers_merchant ON offers (merchant_user_id, created_at DESC);

-- 6. Voucher redemptions (atomic deduction + code hash + refund on issuance failure)
CREATE TABLE IF NOT EXISTS redemptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  offer_id UUID NOT NULL REFERENCES offers(id) ON DELETE RESTRICT,
  cost_points INTEGER NOT NULL CHECK (cost_points > 0),
  code_hash TEXT UNIQUE,
  code_enc TEXT,
  code_last4 TEXT,
  status TEXT NOT NULL CHECK (status IN ('issued', 'redeemed', 'failed_refunded', 'expired')),
  failure_reason TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  validated_at TIMESTAMPTZ,
  validated_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_redemptions_user ON redemptions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_redemptions_offer ON redemptions (offer_id, status);

-- 7. Fraud alerts queue (FR-10)
CREATE TABLE IF NOT EXISTS fraud_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  alert_type TEXT NOT NULL CHECK (
    alert_type IN (
      'duplicate_text',
      'duplicate_media',
      'impossible_travel',
      'high_velocity_checks',
      'challenge_replay',
      'burst_reviews',
      'manual_flag'
    )
  ),
  severity TEXT NOT NULL DEFAULT 'medium' CHECK (severity IN ('low', 'medium', 'high')),
  user_id UUID,
  place_id UUID,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  summary TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'dismissed', 'actioned')),
  resolution_note TEXT,
  resolved_by UUID,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fraud_alerts_status ON fraud_alerts (status, severity DESC, created_at DESC);
