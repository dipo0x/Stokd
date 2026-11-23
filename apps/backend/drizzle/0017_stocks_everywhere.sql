ALTER TABLE "users" ADD COLUMN "not_us_person_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "stocks" ADD COLUMN "total_supply" numeric(40, 18);--> statement-breakpoint
ALTER TABLE "stocks" ADD COLUMN "multiplier" double precision DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "stocks" ADD COLUMN "isin" text;--> statement-breakpoint
ALTER TABLE "stocks" ADD COLUMN "first_mint_at" timestamp with time zone;--> statement-breakpoint
CREATE TABLE "stock_supply" (
	"chain_id" integer NOT NULL,
	"address" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"supply" numeric(40, 18) NOT NULL,
	CONSTRAINT "stock_supply_chain_id_address_at_pk" PRIMARY KEY("chain_id","address","at")
);
--> statement-breakpoint
CREATE TABLE "stock_flows" (
	"chain_id" integer NOT NULL,
	"tx_hash" text NOT NULL,
	"log_index" integer NOT NULL,
	"address" text NOT NULL,
	"kind" text NOT NULL,
	"wallet" text NOT NULL,
	"amount" numeric(78, 0) NOT NULL,
	"block_number" bigint NOT NULL,
	"block_time" timestamp with time zone NOT NULL,
	CONSTRAINT "stock_flows_chain_id_tx_hash_log_index_pk" PRIMARY KEY("chain_id","tx_hash","log_index"),
	CONSTRAINT "stock_flows_kind" CHECK ("kind" in ('created', 'redeemed')),
	CONSTRAINT "stock_flows_amount_uint" CHECK ("amount" >= 0)
);
--> statement-breakpoint
CREATE INDEX "stock_flows_address_block_time_index" ON "stock_flows" USING btree ("address","block_time");--> statement-breakpoint
ALTER TABLE "xstock_orders" ADD COLUMN "route" text DEFAULT 'relay' NOT NULL;--> statement-breakpoint
ALTER TABLE "xstock_orders" ADD COLUMN "issuer" text DEFAULT 'xstocks' NOT NULL;--> statement-breakpoint
ALTER TABLE "xstock_orders" ADD COLUMN "stage" text;--> statement-breakpoint
ALTER TABLE "xstock_orders" ADD COLUMN "origin" text DEFAULT 'phone' NOT NULL;--> statement-breakpoint
ALTER TABLE "xstock_orders" ADD COLUMN "jupiter" jsonb;--> statement-breakpoint
ALTER TABLE "xstock_orders" ADD COLUMN "attestation_uid" text;--> statement-breakpoint
CREATE INDEX "xstock_orders_stage_index" ON "xstock_orders" USING btree ("stage");
