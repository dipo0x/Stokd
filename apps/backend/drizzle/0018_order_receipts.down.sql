-- Rollback for 0018_order_receipts.sql. Not run by the drizzle migrator; run it by hand, then remove 0018 from
-- meta/_journal.json and from drizzle.__drizzle_migrations (see apps/backend/DATABASE.md).
-- Roll back the code first: receipts/worker.ts reads and writes this table. Receipts already written on Base
-- stay there and stay linked from xstock_orders.attestation_uid; only in-progress attempts are forgotten.
BEGIN;

DROP TABLE IF EXISTS "order_receipts";

COMMIT;
