-- Rollback for 0020_signup_source.sql. Not run by the drizzle migrator; run it by hand, then remove 0020 from
-- meta/_journal.json and from drizzle.__drizzle_migrations (see apps/backend/DATABASE.md).
-- Roll back the code first: routes/users.ts writes this column when a profile is created.
BEGIN;

ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "users_signup_source_valid";
ALTER TABLE "users" DROP COLUMN IF EXISTS "signup_source";

COMMIT;
