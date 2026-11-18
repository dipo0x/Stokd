DROP INDEX "portfolio_snapshots_user_id_at_index";--> statement-breakpoint
ALTER TABLE "price_alerts" ALTER COLUMN "target" SET DATA TYPE numeric(24, 8);--> statement-breakpoint
ALTER TABLE "price_alerts" ALTER COLUMN "triggered_price" SET DATA TYPE numeric(24, 8);--> statement-breakpoint
ALTER TABLE "agent_connections" ADD CONSTRAINT "agent_connections_client_id_oauth_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."oauth_clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_codes" ADD CONSTRAINT "oauth_codes_client_id_oauth_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."oauth_clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "squad_messages" ADD CONSTRAINT "squad_messages_reply_to_fk" FOREIGN KEY ("reply_to") REFERENCES "public"."squad_messages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_connections_refresh_hash_index" ON "agent_connections" USING btree ("refresh_hash");--> statement-breakpoint
CREATE INDEX "auth_nonces_expires_at_index" ON "auth_nonces" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "email_codes_expires_at_index" ON "email_codes" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "notifications_sent_user_id_sent_at_index" ON "notifications_sent" USING btree ("user_id","sent_at");--> statement-breakpoint
CREATE INDEX "oauth_codes_expires_at_index" ON "oauth_codes" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "seats_payer_index" ON "seats" USING btree ("payer");--> statement-breakpoint
CREATE INDEX "squads_chain_id_created_at_squad_id_index" ON "squads" USING btree ("chain_id","created_at","squad_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_unique" ON "users" USING btree ("email");--> statement-breakpoint
CREATE INDEX "users_handle_prefix_index" ON "users" USING btree ("handle" text_pattern_ops);--> statement-breakpoint
ALTER TABLE "agent_connections" ADD CONSTRAINT "agent_connections_address_lower" CHECK ("agent_connections"."address" = lower("agent_connections"."address"));--> statement-breakpoint
ALTER TABLE "agent_limits" ADD CONSTRAINT "agent_limits_caps" CHECK ("agent_limits"."per_trade" > 0 and "agent_limits"."per_trade" <= "agent_limits"."daily");--> statement-breakpoint
ALTER TABLE "allowance_buys" ADD CONSTRAINT "allowance_buys_usdc_in_non_negative" CHECK ("allowance_buys"."usdc_in" >= 0);--> statement-breakpoint
ALTER TABLE "allowance_buys" ADD CONSTRAINT "allowance_buys_stock_out_non_negative" CHECK ("allowance_buys"."stock_out" >= 0);--> statement-breakpoint
ALTER TABLE "allowance_requests" ADD CONSTRAINT "allowance_requests_amount_non_negative" CHECK ("allowance_requests"."amount" >= 0);--> statement-breakpoint
ALTER TABLE "allowances" ADD CONSTRAINT "allowances_balance_non_negative" CHECK ("allowances"."balance" >= 0);--> statement-breakpoint
ALTER TABLE "allowances" ADD CONSTRAINT "allowances_weekly_cap_non_negative" CHECK ("allowances"."weekly_cap" >= 0);--> statement-breakpoint
ALTER TABLE "allowances" ADD CONSTRAINT "allowances_per_buy_cap_non_negative" CHECK ("allowances"."per_buy_cap" >= 0);--> statement-breakpoint
ALTER TABLE "allowances" ADD CONSTRAINT "allowances_spent_this_week_non_negative" CHECK ("allowances"."spent_this_week" >= 0);--> statement-breakpoint
ALTER TABLE "boost_grants" ADD CONSTRAINT "boost_grants_usdc_spent_non_negative" CHECK ("boost_grants"."usdc_spent" >= 0);--> statement-breakpoint
ALTER TABLE "boost_grants" ADD CONSTRAINT "boost_grants_stock_amount_non_negative" CHECK ("boost_grants"."stock_amount" >= 0);--> statement-breakpoint
ALTER TABLE "boost_pools" ADD CONSTRAINT "boost_pools_rate_bps_range" CHECK ("boost_pools"."rate_bps" >= 0 and "boost_pools"."rate_bps" <= 10000);--> statement-breakpoint
ALTER TABLE "boost_pools" ADD CONSTRAINT "boost_pools_cap_per_buyer_non_negative" CHECK ("boost_pools"."cap_per_buyer" >= 0);--> statement-breakpoint
ALTER TABLE "boost_pools" ADD CONSTRAINT "boost_pools_deposited_non_negative" CHECK ("boost_pools"."deposited" >= 0);--> statement-breakpoint
ALTER TABLE "boost_pools" ADD CONSTRAINT "boost_pools_spent_non_negative" CHECK ("boost_pools"."spent" >= 0);--> statement-breakpoint
ALTER TABLE "boost_pools" ADD CONSTRAINT "boost_pools_withdrawn_non_negative" CHECK ("boost_pools"."withdrawn" >= 0);--> statement-breakpoint
ALTER TABLE "email_codes" ADD CONSTRAINT "email_codes_attempts_non_negative" CHECK ("email_codes"."attempts" >= 0);--> statement-breakpoint
ALTER TABLE "portfolio_snapshots" ADD CONSTRAINT "portfolio_snapshots_value_non_negative" CHECK ("portfolio_snapshots"."value" >= 0);--> statement-breakpoint
ALTER TABLE "portfolio_snapshots" ADD CONSTRAINT "portfolio_snapshots_invested_non_negative" CHECK ("portfolio_snapshots"."invested" >= 0);--> statement-breakpoint
ALTER TABLE "price_alerts" ADD CONSTRAINT "price_alerts_target_positive" CHECK ("price_alerts"."target" > 0);--> statement-breakpoint
ALTER TABLE "seats" ADD CONSTRAINT "seats_amount_non_negative" CHECK ("seats"."amount" >= 0);--> statement-breakpoint
ALTER TABLE "seats" ADD CONSTRAINT "seats_shares_non_negative" CHECK ("seats"."shares" >= 0);--> statement-breakpoint
ALTER TABLE "squad_messages" ADD CONSTRAINT "squad_messages_kind" CHECK ("squad_messages"."kind" in ('text', 'stokd', 'system'));--> statement-breakpoint
ALTER TABLE "squad_messages" ADD CONSTRAINT "squad_messages_body_length" CHECK (char_length("squad_messages"."body") between 1 and 4000);--> statement-breakpoint
ALTER TABLE "squad_messages" ADD CONSTRAINT "squad_messages_author_lower" CHECK ("squad_messages"."author" = lower("squad_messages"."author"));--> statement-breakpoint
ALTER TABLE "squad_messages" ADD CONSTRAINT "squad_messages_author_kind" CHECK (("squad_messages"."kind" = 'text') = ("squad_messages"."author" is not null));--> statement-breakpoint
ALTER TABLE "squads" ADD CONSTRAINT "squads_seats_positive" CHECK ("squads"."seats" > 0);--> statement-breakpoint
ALTER TABLE "squads" ADD CONSTRAINT "squads_seats_taken_range" CHECK ("squads"."seats_taken" >= 0 and "squads"."seats_taken" <= "squads"."seats");--> statement-breakpoint
ALTER TABLE "squads" ADD CONSTRAINT "squads_seat_price_non_negative" CHECK ("squads"."seat_price" >= 0);--> statement-breakpoint
ALTER TABLE "squads" ADD CONSTRAINT "squads_usdc_in_non_negative" CHECK ("squads"."usdc_in" >= 0);--> statement-breakpoint
ALTER TABLE "squads" ADD CONSTRAINT "squads_stock_out_non_negative" CHECK ("squads"."stock_out" >= 0);--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_email_lower" CHECK ("users"."email" = lower("users"."email"));