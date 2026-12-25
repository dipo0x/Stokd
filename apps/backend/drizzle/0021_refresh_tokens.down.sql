-- Rollback for 0021_refresh_tokens.sql. Not run by the drizzle migrator; run it by hand, then remove 0021 from
-- meta/_journal.json and from drizzle.__drizzle_migrations (see apps/backend/DATABASE.md).
-- Roll back the code first: auth/refreshTokens.ts reads and writes this table on every sign-in and refresh.
BEGIN;

DROP TABLE IF EXISTS "refresh_tokens";

COMMIT;
