-- Rollback for 0013_push_prefs_receipts.sql. Not run by the drizzle migrator (it only reads files listed in
-- meta/_journal.json); run it by hand, then remove 0013 from the journal and from
-- drizzle.__drizzle_migrations (see apps/backend/DATABASE.md, "Rolling back a migration").
-- Roll back the code first: push/expo.ts reads users.push_squads / push_boosts and writes push_receipts.
-- Dropping the columns loses everyone's Squad / Boost alert choices (they fall back to "on" after a re-apply);
-- dropping push_receipts loses the pending receipt checks (the tokens are just not pruned for those sends).
BEGIN;

DROP TABLE IF EXISTS "push_receipts";
ALTER TABLE "users" DROP COLUMN IF EXISTS "push_squads";
ALTER TABLE "users" DROP COLUMN IF EXISTS "push_boosts";

COMMIT;
