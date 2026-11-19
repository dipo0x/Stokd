-- Rollback for 0014_xstocks.sql. Not run by the drizzle migrator; run it by hand, then remove 0014 from
-- meta/_journal.json and from drizzle.__drizzle_migrations (see apps/backend/DATABASE.md).
-- Roll back the code first: routes/xstocks.ts reads users.solana_address and xstock_orders.
-- Dropping these loses everyone's linked Solana address and their xStock order history (the stocks themselves
-- stay in their Solana wallets).
BEGIN;

DROP TABLE IF EXISTS "xstock_orders";
ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "users_solana_address_unique";
ALTER TABLE "users" DROP COLUMN IF EXISTS "solana_address";

COMMIT;
