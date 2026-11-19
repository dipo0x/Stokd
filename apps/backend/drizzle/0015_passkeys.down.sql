-- Rollback for 0015_passkeys.sql. Not run by the drizzle migrator; run it by hand, then remove 0015 from
-- meta/_journal.json and from drizzle.__drizzle_migrations (see apps/backend/DATABASE.md).
-- Roll back the code first: routes/passkey.ts reads and writes these tables.
-- Dropping them removes every registered passkey; people sign in with their wallet (Face ID) again and can
-- re-create a passkey afterwards.
BEGIN;

DROP TABLE IF EXISTS "passkey_challenges";
DROP TABLE IF EXISTS "passkeys";

COMMIT;
