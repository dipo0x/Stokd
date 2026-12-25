-- Rollback for 0024_portfolio_privacy.sql. Not run by the drizzle migrator; run it by hand, then remove 0024
-- from meta/_journal.json and from drizzle.__drizzle_migrations (see apps/backend/DATABASE.md).
-- Roll back the code first: routes/users.ts and routes/history.ts read this column. Without it every
-- portfolio is public again, including those of people who made theirs private.
BEGIN;

ALTER TABLE "users" DROP COLUMN IF EXISTS "portfolio_public";

COMMIT;
