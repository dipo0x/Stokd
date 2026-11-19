-- Rollback for 0012_revoked_wallets.sql. Not run by the drizzle migrator (it only reads files listed in
-- meta/_journal.json); run it by hand, then remove 0012 from the journal and from
-- drizzle.__drizzle_migrations (see apps/backend/DATABASE.md, "Rolling back a migration").
-- Dropping revoked_wallets makes every unexpired session JWT of an erased account valid again (as a
-- wallet-only session: the profile itself stays deleted). Roll back the code first: requireAuth reads
-- this table and fails closed (500) while it is missing.
BEGIN;

DROP TABLE IF EXISTS "revoked_wallets";

COMMIT;
