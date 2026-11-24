DROP INDEX IF EXISTS "xstock_orders_stage_index";
ALTER TABLE "xstock_orders" DROP COLUMN IF EXISTS "attestation_uid", DROP COLUMN IF EXISTS "jupiter", DROP COLUMN IF EXISTS "origin", DROP COLUMN IF EXISTS "stage", DROP COLUMN IF EXISTS "issuer", DROP COLUMN IF EXISTS "route";
DROP TABLE IF EXISTS "stock_flows";
DROP TABLE IF EXISTS "stock_supply";
ALTER TABLE "stocks" DROP COLUMN IF EXISTS "first_mint_at", DROP COLUMN IF EXISTS "isin", DROP COLUMN IF EXISTS "multiplier", DROP COLUMN IF EXISTS "total_supply";
ALTER TABLE "users" DROP COLUMN IF EXISTS "not_us_person_at";
