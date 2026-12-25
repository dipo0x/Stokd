-- Rollback for 0023_pin_resets.sql. Not run by the drizzle migrator; run it by hand, then remove 0023 from
-- meta/_journal.json and from drizzle.__drizzle_migrations (see apps/backend/DATABASE.md).
-- Roll back the code first: routes/users.ts reads and writes this column. Without it, a session alone can
-- clear the PIN's wrong tries as often as it likes again.
BEGIN;

ALTER TABLE "users" DROP COLUMN IF EXISTS "pin_reset_at";

COMMIT;
