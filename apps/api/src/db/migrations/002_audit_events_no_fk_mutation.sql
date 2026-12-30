-- Drop the ON DELETE SET NULL foreign key on audit_events.actor_user_id so
-- purging/deleting a user row does not trigger an UPDATE on the append-only audit log.
-- Historical audit entries retain the opaque actor UUID permanently.
ALTER TABLE audit_events
  DROP CONSTRAINT IF EXISTS audit_events_actor_user_id_fkey;
