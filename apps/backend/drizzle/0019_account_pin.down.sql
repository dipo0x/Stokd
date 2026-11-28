-- Rollback for 0019_account_pin.sql. Not run by the drizzle migrator; run it by hand, then remove 0019 from
-- meta/_journal.json and from drizzle.__drizzle_migrations (see apps/backend/DATABASE.md).
-- Roll back the code first: routes/users.ts reads and writes these columns. Phones keep their own copy of the
-- PIN, so nobody is locked out; they only lose the account-wide one.
BEGIN;

ALTER TABLE "users" DROP COLUMN IF EXISTS "pin_hash";
ALTER TABLE "users" DROP COLUMN IF EXISTS "pin_tries";

COMMIT;
