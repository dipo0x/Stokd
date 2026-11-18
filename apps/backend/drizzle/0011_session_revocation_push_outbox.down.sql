-- Rollback for 0011_session_revocation_push_outbox.sql. Not run by the drizzle migrator (it only reads
-- files listed in meta/_journal.json); run it by hand, then remove 0011 from the journal and from
-- drizzle.__drizzle_migrations (see apps/backend/DATABASE.md, "Rolling back a migration").
-- Dropping sessions_valid_after makes every unexpired session JWT valid again, including ones a user
-- signed out of; dropping push_outbox loses pending push retries.
BEGIN;

DROP TABLE IF EXISTS "push_outbox";
ALTER TABLE "users" DROP COLUMN IF EXISTS "sessions_valid_after";

COMMIT;
