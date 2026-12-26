-- Rollback for 0025_security_center.sql. Not run by the drizzle migrator; run it by hand, then remove 0025
-- from meta/_journal.json and from drizzle.__drizzle_migrations (see apps/backend/DATABASE.md).
-- Roll back the code first: routes/security.ts, auth/refreshTokens.ts, security/events.ts and email/send.ts read
-- these columns. The account activity log is lost, and emails stop carrying anti-phishing codes.
BEGIN;

ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "users_anti_phishing_code_format";
ALTER TABLE "users" DROP COLUMN IF EXISTS "anti_phishing_code";

ALTER TABLE "refresh_tokens" DROP CONSTRAINT IF EXISTS "refresh_tokens_country_format";
ALTER TABLE "refresh_tokens" DROP CONSTRAINT IF EXISTS "refresh_tokens_device_length";
ALTER TABLE "refresh_tokens" DROP COLUMN IF EXISTS "signed_in_at";
ALTER TABLE "refresh_tokens" DROP COLUMN IF EXISTS "country";
ALTER TABLE "refresh_tokens" DROP COLUMN IF EXISTS "device";

DROP TRIGGER IF EXISTS "security_events_no_update" ON "security_events";
DROP FUNCTION IF EXISTS "security_events_append_only"();
DROP TABLE IF EXISTS "security_events";

COMMIT;
