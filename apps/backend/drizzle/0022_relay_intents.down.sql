-- Rollback for 0022_relay_intents.sql. Not run by the drizzle migrator; run it by hand, then remove 0022 from
-- meta/_journal.json and from drizzle.__drizzle_migrations (see apps/backend/DATABASE.md).
-- Roll back the code first: xstocks/intents.ts writes this table on every Relay buy and reads it when the order is recorded.
BEGIN;

DROP TABLE IF EXISTS "relay_intents";

COMMIT;
