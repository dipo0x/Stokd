CREATE TYPE "public"."boost_grant_status" AS ENUM('locked', 'vested', 'forfeited');--> statement-breakpoint
CREATE TYPE "public"."push_platform" AS ENUM('ios', 'android', 'web');--> statement-breakpoint
CREATE TYPE "public"."squad_status" AS ENUM('open', 'filled', 'refunded');--> statement-breakpoint
CREATE TABLE "auth_nonces" (
	"nonce" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "boost_grants" (
	"chain_id" integer NOT NULL,
	"pool_id" numeric(78, 0) NOT NULL,
	"squad_id" numeric(78, 0) NOT NULL,
	"member" text NOT NULL,
	"usdc_spent" numeric(78, 0) NOT NULL,
	"stock_amount" numeric(78, 0) NOT NULL,
	"vests_at" timestamp with time zone NOT NULL,
	"status" "boost_grant_status" DEFAULT 'locked' NOT NULL,
	"locked_tx" text NOT NULL,
	"settled_tx" text,
	"settled_at" timestamp with time zone,
	"unlock_notified_at" timestamp with time zone,
	CONSTRAINT "boost_grants_chain_id_pool_id_squad_id_member_pk" PRIMARY KEY("chain_id","pool_id","squad_id","member")
);
--> statement-breakpoint
CREATE TABLE "boost_pools" (
	"chain_id" integer NOT NULL,
	"pool_id" numeric(78, 0) NOT NULL,
	"sponsor" text NOT NULL,
	"stock" text NOT NULL,
	"rate_bps" integer NOT NULL,
	"cap_per_buyer" numeric(78, 0) NOT NULL,
	"deposited" numeric(78, 0) NOT NULL,
	"spent" numeric(78, 0) DEFAULT '0' NOT NULL,
	"withdrawn" numeric(78, 0) DEFAULT '0' NOT NULL,
	"gate" text,
	"ends_at" timestamp with time zone NOT NULL,
	"created_tx" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "boost_pools_chain_id_pool_id_pk" PRIMARY KEY("chain_id","pool_id")
);
--> statement-breakpoint
CREATE TABLE "chain_events" (
	"chain_id" integer NOT NULL,
	"block_number" bigint NOT NULL,
	"block_time" timestamp with time zone NOT NULL,
	"tx_hash" text NOT NULL,
	"log_index" integer NOT NULL,
	"contract" text NOT NULL,
	"event_name" text NOT NULL,
	"args" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chain_events_chain_id_tx_hash_log_index_pk" PRIMARY KEY("chain_id","tx_hash","log_index")
);
--> statement-breakpoint
CREATE TABLE "indexer_cursors" (
	"name" text PRIMARY KEY NOT NULL,
	"chain_id" integer NOT NULL,
	"last_block" bigint NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notifications_sent" (
	"key" text NOT NULL,
	"user_id" uuid NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notifications_sent_key_userId_unique" UNIQUE("key","user_id")
);
--> statement-breakpoint
CREATE TABLE "push_tokens" (
	"token" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"platform" "push_platform" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "seats" (
	"chain_id" integer NOT NULL,
	"squad_id" numeric(78, 0) NOT NULL,
	"member" text NOT NULL,
	"payer" text NOT NULL,
	"amount" numeric(78, 0) NOT NULL,
	"shares" numeric(78, 0),
	"refunded" boolean DEFAULT false NOT NULL,
	"tx_hash" text NOT NULL,
	"taken_at" timestamp with time zone NOT NULL,
	CONSTRAINT "seats_chain_id_squad_id_member_pk" PRIMARY KEY("chain_id","squad_id","member")
);
--> statement-breakpoint
CREATE TABLE "squads" (
	"chain_id" integer NOT NULL,
	"squad_id" numeric(78, 0) NOT NULL,
	"creator" text NOT NULL,
	"stock" text NOT NULL,
	"seats" integer NOT NULL,
	"seat_price" numeric(78, 0) NOT NULL,
	"deadline" timestamp with time zone NOT NULL,
	"gate" text,
	"status" "squad_status" DEFAULT 'open' NOT NULL,
	"seats_taken" integer DEFAULT 0 NOT NULL,
	"usdc_in" numeric(78, 0),
	"stock_out" numeric(78, 0),
	"created_tx" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"filled_tx" text,
	"filled_at" timestamp with time zone,
	"refunded_at" timestamp with time zone,
	CONSTRAINT "squads_chain_id_squad_id_pk" PRIMARY KEY("chain_id","squad_id")
);
--> statement-breakpoint
CREATE TABLE "stocks" (
	"chain_id" integer NOT NULL,
	"address" text NOT NULL,
	"symbol" text NOT NULL,
	"name" text NOT NULL,
	"decimals" integer NOT NULL,
	"price_feed" text,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "stocks_chain_id_address_pk" PRIMARY KEY("chain_id","address")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"address" text NOT NULL,
	"handle" text,
	"avatar" text,
	"country" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_address_unique" UNIQUE("address"),
	CONSTRAINT "users_handle_unique" UNIQUE("handle"),
	CONSTRAINT "users_address_lower" CHECK ("users"."address" = lower("users"."address")),
	CONSTRAINT "users_handle_format" CHECK ("users"."handle" ~ '^[a-z0-9_]{3,15}$')
);
--> statement-breakpoint
ALTER TABLE "notifications_sent" ADD CONSTRAINT "notifications_sent_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_tokens" ADD CONSTRAINT "push_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "boost_grants_member_index" ON "boost_grants" USING btree ("member");--> statement-breakpoint
CREATE INDEX "boost_grants_status_vests_at_index" ON "boost_grants" USING btree ("status","vests_at");--> statement-breakpoint
CREATE INDEX "boost_pools_sponsor_index" ON "boost_pools" USING btree ("sponsor");--> statement-breakpoint
CREATE INDEX "boost_pools_stock_index" ON "boost_pools" USING btree ("stock");--> statement-breakpoint
CREATE INDEX "chain_events_chain_id_block_number_log_index_index" ON "chain_events" USING btree ("chain_id","block_number","log_index");--> statement-breakpoint
CREATE INDEX "push_tokens_user_id_index" ON "push_tokens" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "seats_member_index" ON "seats" USING btree ("member");--> statement-breakpoint
CREATE INDEX "squads_status_deadline_index" ON "squads" USING btree ("status","deadline");--> statement-breakpoint
CREATE INDEX "squads_creator_index" ON "squads" USING btree ("creator");--> statement-breakpoint
CREATE INDEX "squads_stock_index" ON "squads" USING btree ("stock");