-- Phase 2: Visit Verification (FR-03), Reviews & Drafts (FR-04/05),
-- Media Safety, Reporting, Moderation & Appeals (FR-08)

-- 1. One-time authenticated location check challenges (replay prevention)
CREATE TABLE IF NOT EXISTS visit_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  place_id UUID NOT NULL REFERENCES places(id) ON DELETE CASCADE,
  nonce_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_visit_challenges_user_place ON visit_challenges (user_id, place_id, created_at DESC);

-- 2. Visits with encrypted short-lived raw proof & 7-day recent visit token
CREATE TABLE IF NOT EXISTS visits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  place_id UUID NOT NULL REFERENCES places(id) ON DELETE CASCADE,
  challenge_id UUID UNIQUE REFERENCES visit_challenges(id) ON DELETE SET NULL,
  evidence_type TEXT NOT NULL CHECK (evidence_type IN ('on_site_gps', 'partner_qr', 'receipt', 'none')),
  status TEXT NOT NULL CHECK (status IN ('verified', 'pending_manual_review', 'not_verified', 'rejected')),
  risk_band TEXT NOT NULL DEFAULT 'low' CHECK (risk_band IN ('low', 'medium', 'high')),
  failure_reason TEXT,
  distance_meters INTEGER,
  accuracy_meters INTEGER,
  raw_proof_enc TEXT,
  raw_proof_expires_at TIMESTAMPTZ,
  raw_proof_purged_at TIMESTAMPTZ,
  verified_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_visits_user_place ON visits (user_id, place_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_visits_raw_proof_expiry
  ON visits (raw_proof_expires_at)
  WHERE raw_proof_enc IS NOT NULL AND raw_proof_purged_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_visits_moderation_queue
  ON visits (status, created_at ASC)
  WHERE status = 'pending_manual_review';

-- 3. Resumable review drafts (one draft per user/place)
CREATE TABLE IF NOT EXISTS review_drafts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  place_id UUID NOT NULL REFERENCES places(id) ON DELETE CASCADE,
  stars SMALLINT CHECK (stars BETWEEN 1 AND 5),
  category_ratings JSONB,
  text TEXT NOT NULL DEFAULT '',
  visit_date DATE,
  visit_id UUID REFERENCES visits(id) ON DELETE SET NULL,
  disclosure_type TEXT NOT NULL DEFAULT 'none'
    CHECK (disclosure_type IN ('none', 'staff_or_owner', 'free_item', 'invited_tasting', 'other_conflict')),
  disclosure_note TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, place_id)
);

-- 4. Published & moderated reviews (one active review per user/place)
CREATE TABLE IF NOT EXISTS reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  place_id UUID NOT NULL REFERENCES places(id) ON DELETE CASCADE,
  visit_id UUID REFERENCES visits(id) ON DELETE SET NULL,
  stars SMALLINT NOT NULL CHECK (stars BETWEEN 1 AND 5),
  category_ratings JSONB,
  text TEXT NOT NULL,
  text_hash TEXT NOT NULL,
  visit_date DATE,
  verification_label TEXT NOT NULL CHECK (
    verification_label IN ('verified_recent', 'verified', 'pending_verification', 'unverified')
  ),
  disclosure_type TEXT NOT NULL DEFAULT 'none'
    CHECK (disclosure_type IN ('none', 'staff_or_owner', 'free_item', 'invited_tasting', 'other_conflict')),
  disclosure_note TEXT,
  incentive_status TEXT NOT NULL DEFAULT 'ineligible_unverified' CHECK (
    incentive_status IN (
      'eligible_pending_rewards',
      'pending_check',
      'rewarded',
      'ineligible_unverified',
      'ineligible_conflicted',
      'ineligible_edit',
      'ineligible_cap',
      'reversed'
    )
  ),
  status TEXT NOT NULL DEFAULT 'published' CHECK (
    status IN ('published', 'pending_review', 'hidden', 'removed', 'deleted')
  ),
  moderation_reason TEXT,
  is_edited BOOLEAN NOT NULL DEFAULT FALSE,
  edit_count INTEGER NOT NULL DEFAULT 0,
  risk_flags TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_reviews_one_active_per_user_place
  ON reviews (user_id, place_id)
  WHERE status NOT IN ('removed', 'deleted');

CREATE INDEX IF NOT EXISTS idx_reviews_place_visible
  ON reviews (place_id, created_at DESC)
  WHERE status = 'published';

CREATE INDEX IF NOT EXISTS idx_reviews_text_hash ON reviews (text_hash);
CREATE INDEX IF NOT EXISTS idx_reviews_moderation_queue
  ON reviews (status, created_at ASC)
  WHERE status = 'pending_review';

-- 5. Immutable review edit history (FR-05: edited reviews retain history)
CREATE TABLE IF NOT EXISTS review_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id UUID NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  stars SMALLINT NOT NULL CHECK (stars BETWEEN 1 AND 5),
  category_ratings JSONB,
  text TEXT NOT NULL,
  disclosure_type TEXT NOT NULL,
  disclosure_note TEXT,
  edited_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (review_id, version)
);

-- 6. Private review media (EXIF stripped, SHA-256 deduplicated, signed URLs)
CREATE TABLE IF NOT EXISTS review_media (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  place_id UUID NOT NULL REFERENCES places(id) ON DELETE CASCADE,
  review_id UUID REFERENCES reviews(id) ON DELETE SET NULL,
  object_key TEXT NOT NULL UNIQUE,
  raw_object_key TEXT,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes INTEGER NOT NULL,
  sha256_hash TEXT NOT NULL,
  exif_stripped BOOLEAN NOT NULL DEFAULT FALSE,
  width INTEGER,
  height INTEGER,
  moderation_status TEXT NOT NULL DEFAULT 'approved' CHECK (
    moderation_status IN ('awaiting_upload', 'pending_review', 'approved', 'rejected')
  ),
  moderation_reason TEXT,
  duplicate_warning BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_review_media_review ON review_media (review_id);
CREATE INDEX IF NOT EXISTS idx_review_media_hash ON review_media (sha256_hash);
CREATE INDEX IF NOT EXISTS idx_review_media_moderation
  ON review_media (moderation_status, created_at ASC)
  WHERE moderation_status = 'pending_review';

-- 7. Content/place/photo reports (FR-08, 48h standard SLA)
CREATE TABLE IF NOT EXISTS reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('review', 'place', 'media')),
  target_id UUID NOT NULL,
  reason_code TEXT NOT NULL CHECK (
    reason_code IN (
      'harassment',
      'doxxing',
      'spam',
      'fabricated',
      'threats',
      'privacy_violation',
      'conflict_undisclosed',
      'inappropriate_photo',
      'other'
    )
  ),
  details TEXT,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal', 'urgent')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_review', 'resolved_action', 'dismissed')),
  resolution_reason TEXT,
  resolved_by UUID,
  sla_due_at TIMESTAMPTZ NOT NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reports_queue ON reports (status, priority DESC, sla_due_at ASC);

-- 8. Contributor appeals for moderation/verification decisions (FR-08)
CREATE TABLE IF NOT EXISTS appeals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('review', 'visit', 'media')),
  target_id UUID NOT NULL,
  explanation TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'upheld', 'overturned')),
  decision_reason TEXT,
  decided_by UUID,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_appeals_one_open_per_target
  ON appeals (user_id, target_type, target_id)
  WHERE status = 'open';

-- 9. Update audit_events target references & moderation decisions table
CREATE TABLE IF NOT EXISTS moderation_decisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  target_type TEXT NOT NULL CHECK (target_type IN ('review', 'visit', 'media', 'report', 'appeal')),
  target_id UUID NOT NULL,
  decision TEXT NOT NULL,
  reason TEXT NOT NULL,
  moderator_user_id UUID NOT NULL,
  moderator_role TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_moderation_decisions_target ON moderation_decisions (target_type, target_id, created_at DESC);
