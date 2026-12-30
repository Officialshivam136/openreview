-- Drop ON DELETE SET NULL / RESTRICT foreign keys on immutable points_ledger so deleting
-- or purging a place, review, or user account never attempts to UPDATE ledger rows.
-- Historical ledger entries preserve the opaque UUIDs permanently for audit & reconciliation.
ALTER TABLE points_ledger
  DROP CONSTRAINT IF EXISTS points_ledger_review_id_fkey,
  DROP CONSTRAINT IF EXISTS points_ledger_place_id_fkey,
  DROP CONSTRAINT IF EXISTS points_ledger_user_id_fkey;
