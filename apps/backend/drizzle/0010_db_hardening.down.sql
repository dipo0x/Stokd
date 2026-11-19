-- Rollback for 0010_db_hardening.sql. Not run by the drizzle migrator (it only reads files listed in
-- meta/_journal.json); run it by hand in one transaction, then remove 0010 from the journal and
-- from drizzle.__drizzle_migrations (see apps/backend/DATABASE.md, "Rolling back a migration").
BEGIN;

ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "users_email_lower";
ALTER TABLE "squads" DROP CONSTRAINT IF EXISTS "squads_stock_out_non_negative";
ALTER TABLE "squads" DROP CONSTRAINT IF EXISTS "squads_usdc_in_non_negative";
ALTER TABLE "squads" DROP CONSTRAINT IF EXISTS "squads_seat_price_non_negative";
ALTER TABLE "squads" DROP CONSTRAINT IF EXISTS "squads_seats_taken_range";
ALTER TABLE "squads" DROP CONSTRAINT IF EXISTS "squads_seats_positive";
ALTER TABLE "squad_messages" DROP CONSTRAINT IF EXISTS "squad_messages_author_kind";
ALTER TABLE "squad_messages" DROP CONSTRAINT IF EXISTS "squad_messages_author_lower";
ALTER TABLE "squad_messages" DROP CONSTRAINT IF EXISTS "squad_messages_body_length";
ALTER TABLE "squad_messages" DROP CONSTRAINT IF EXISTS "squad_messages_kind";
ALTER TABLE "seats" DROP CONSTRAINT IF EXISTS "seats_shares_non_negative";
ALTER TABLE "seats" DROP CONSTRAINT IF EXISTS "seats_amount_non_negative";
ALTER TABLE "price_alerts" DROP CONSTRAINT IF EXISTS "price_alerts_target_positive";
ALTER TABLE "portfolio_snapshots" DROP CONSTRAINT IF EXISTS "portfolio_snapshots_invested_non_negative";
ALTER TABLE "portfolio_snapshots" DROP CONSTRAINT IF EXISTS "portfolio_snapshots_value_non_negative";
ALTER TABLE "email_codes" DROP CONSTRAINT IF EXISTS "email_codes_attempts_non_negative";
ALTER TABLE "boost_pools" DROP CONSTRAINT IF EXISTS "boost_pools_withdrawn_non_negative";
ALTER TABLE "boost_pools" DROP CONSTRAINT IF EXISTS "boost_pools_spent_non_negative";
ALTER TABLE "boost_pools" DROP CONSTRAINT IF EXISTS "boost_pools_deposited_non_negative";
ALTER TABLE "boost_pools" DROP CONSTRAINT IF EXISTS "boost_pools_cap_per_buyer_non_negative";
ALTER TABLE "boost_pools" DROP CONSTRAINT IF EXISTS "boost_pools_rate_bps_range";
ALTER TABLE "boost_grants" DROP CONSTRAINT IF EXISTS "boost_grants_stock_amount_non_negative";
ALTER TABLE "boost_grants" DROP CONSTRAINT IF EXISTS "boost_grants_usdc_spent_non_negative";
ALTER TABLE "allowances" DROP CONSTRAINT IF EXISTS "allowances_spent_this_week_non_negative";
ALTER TABLE "allowances" DROP CONSTRAINT IF EXISTS "allowances_per_buy_cap_non_negative";
ALTER TABLE "allowances" DROP CONSTRAINT IF EXISTS "allowances_weekly_cap_non_negative";
ALTER TABLE "allowances" DROP CONSTRAINT IF EXISTS "allowances_balance_non_negative";
ALTER TABLE "allowance_requests" DROP CONSTRAINT IF EXISTS "allowance_requests_amount_non_negative";
ALTER TABLE "allowance_buys" DROP CONSTRAINT IF EXISTS "allowance_buys_stock_out_non_negative";
ALTER TABLE "allowance_buys" DROP CONSTRAINT IF EXISTS "allowance_buys_usdc_in_non_negative";
ALTER TABLE "agent_limits" DROP CONSTRAINT IF EXISTS "agent_limits_caps";
ALTER TABLE "agent_connections" DROP CONSTRAINT IF EXISTS "agent_connections_address_lower";

DROP INDEX IF EXISTS "users_handle_prefix_index";
DROP INDEX IF EXISTS "users_email_unique";
DROP INDEX IF EXISTS "squads_chain_id_created_at_squad_id_index";
DROP INDEX IF EXISTS "seats_payer_index";
DROP INDEX IF EXISTS "oauth_codes_expires_at_index";
DROP INDEX IF EXISTS "notifications_sent_user_id_sent_at_index";
DROP INDEX IF EXISTS "email_codes_expires_at_index";
DROP INDEX IF EXISTS "auth_nonces_expires_at_index";
DROP INDEX IF EXISTS "agent_connections_refresh_hash_index";

ALTER TABLE "squad_messages" DROP CONSTRAINT IF EXISTS "squad_messages_reply_to_fk";
ALTER TABLE "oauth_codes" DROP CONSTRAINT IF EXISTS "oauth_codes_client_id_oauth_clients_id_fk";
ALTER TABLE "agent_connections" DROP CONSTRAINT IF EXISTS "agent_connections_client_id_oauth_clients_id_fk";

-- numeric -> double precision is lossless for any price an alert can hold.
ALTER TABLE "price_alerts" ALTER COLUMN "triggered_price" SET DATA TYPE double precision USING "triggered_price"::double precision;
ALTER TABLE "price_alerts" ALTER COLUMN "target" SET DATA TYPE double precision USING "target"::double precision;

CREATE INDEX IF NOT EXISTS "portfolio_snapshots_user_id_at_index" ON "portfolio_snapshots" USING btree ("user_id","at");

COMMIT;
