-- Phase 4: P1 Personalization (FR-11) & Expanded Proof (FR-12)

-- Allow 'personalization' opt-in consent type
ALTER TABLE consents
  DROP CONSTRAINT IF EXISTS consents_consent_type_check;
ALTER TABLE consents
  ADD CONSTRAINT consents_consent_type_check CHECK (
    consent_type IN (
      'terms',
      'privacy',
      'location_verification',
      'marketing_updates',
      'age_18_plus',
      'personalization'
    )
  );

-- 1. Opt-in saved places (FR-11)
CREATE TABLE IF NOT EXISTS saved_places (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  place_id UUID NOT NULL REFERENCES places(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, place_id)
);

CREATE INDEX IF NOT EXISTS idx_saved_places_user_time ON saved_places (user_id, created_at DESC);

-- 2. Helpful votes on reviews (FR-11)
ALTER TABLE reviews
  ADD COLUMN IF NOT EXISTS helpful_count INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS review_helpful_votes (
  review_id UUID NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (review_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_helpful_votes_review ON review_helpful_votes (review_id);

-- 3. Short-lived partner QR visit verification tokens (FR-12)
CREATE TABLE IF NOT EXISTS partner_qr_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  place_id UUID NOT NULL REFERENCES places(id) ON DELETE CASCADE,
  created_by UUID NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  label TEXT,
  max_uses INTEGER NOT NULL DEFAULT 50 CHECK (max_uses BETWEEN 1 AND 1000),
  uses_count INTEGER NOT NULL DEFAULT 0 CHECK (uses_count >= 0 AND uses_count <= max_uses),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_partner_qr_place_expiry ON partner_qr_tokens (place_id, expires_at DESC);

CREATE TABLE IF NOT EXISTS partner_qr_redemptions (
  token_id UUID NOT NULL REFERENCES partner_qr_tokens(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  visit_id UUID NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
  redeemed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (token_id, user_id)
);

-- 4. Redacted receipt proof submissions & dispute workflow (FR-12)
-- Stored privately; raw receipt media is NEVER returned in public endpoints.
CREATE TABLE IF NOT EXISTS receipt_verifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  place_id UUID NOT NULL REFERENCES places(id) ON DELETE CASCADE,
  visit_id UUID NOT NULL UNIQUE REFERENCES visits(id) ON DELETE CASCADE,
  media_id UUID REFERENCES review_media(id) ON DELETE SET NULL,
  receipt_ref_hash TEXT NOT NULL UNIQUE,
  receipt_date DATE NOT NULL,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'pending_review' CHECK (
    status IN ('pending_review', 'approved', 'rejected', 'disputed')
  ),
  decision_reason TEXT,
  reviewed_by UUID,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_receipt_verifications_queue
  ON receipt_verifications (status, created_at ASC)
  WHERE status IN ('pending_review', 'disputed');
