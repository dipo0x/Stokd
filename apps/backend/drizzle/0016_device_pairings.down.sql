-- Rollback for 0016_device_pairings.sql. Not run by the drizzle migrator; run it by hand, then remove 0016 from
-- meta/_journal.json and from drizzle.__drizzle_migrations (see apps/backend/DATABASE.md).
-- Roll back the code first: routes/pairing.ts reads and writes this table. Only pending QR sign-ins are lost.
BEGIN;

DROP TABLE IF EXISTS "device_pairings";

COMMIT;
