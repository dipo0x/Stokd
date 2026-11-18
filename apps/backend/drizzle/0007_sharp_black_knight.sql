CREATE TYPE "public"."allowance_request_status" AS ENUM('pending', 'approved', 'declined', 'cancelled');--> statement-breakpoint
CREATE TABLE "allowance_buys" (
	"chain_id" integer NOT NULL,
	"tx" text NOT NULL,
	"log_index" integer NOT NULL,
	"grant_id" numeric(78, 0) NOT NULL,
	"member" text NOT NULL,
	"stock" text NOT NULL,
	"usdc_in" numeric(78, 0) NOT NULL,
	"stock_out" numeric(78, 0) NOT NULL,
	"request_id" numeric(78, 0),
	"at" timestamp with time zone NOT NULL,
	CONSTRAINT "allowance_buys_chain_id_tx_log_index_pk" PRIMARY KEY("chain_id","tx","log_index")
);
--> statement-breakpoint
CREATE TABLE "allowance_requests" (
	"chain_id" integer NOT NULL,
	"request_id" numeric(78, 0) NOT NULL,
	"grant_id" numeric(78, 0) NOT NULL,
	"member" text NOT NULL,
	"stock" text NOT NULL,
	"amount" numeric(78, 0) NOT NULL,
	"status" "allowance_request_status" DEFAULT 'pending' NOT NULL,
	"created_tx" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"resolved_tx" text,
	"resolved_at" timestamp with time zone,
	CONSTRAINT "allowance_requests_chain_id_request_id_pk" PRIMARY KEY("chain_id","request_id")
);
--> statement-breakpoint
CREATE TABLE "allowance_stocks" (
	"chain_id" integer NOT NULL,
	"grant_id" numeric(78, 0) NOT NULL,
	"stock" text NOT NULL,
	"allowed" boolean DEFAULT true NOT NULL,
	CONSTRAINT "allowance_stocks_chain_id_grant_id_stock_pk" PRIMARY KEY("chain_id","grant_id","stock")
);
--> statement-breakpoint
CREATE TABLE "allowances" (
	"chain_id" integer NOT NULL,
	"grant_id" numeric(78, 0) NOT NULL,
	"sponsor" text NOT NULL,
	"member" text NOT NULL,
	"balance" numeric(78, 0) DEFAULT '0' NOT NULL,
	"weekly_cap" numeric(78, 0) DEFAULT '0' NOT NULL,
	"per_buy_cap" numeric(78, 0) DEFAULT '0' NOT NULL,
	"allow_all" boolean DEFAULT false NOT NULL,
	"closed" boolean DEFAULT false NOT NULL,
	"week_start" timestamp with time zone NOT NULL,
	"spent_this_week" numeric(78, 0) DEFAULT '0' NOT NULL,
	"created_tx" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "allowances_chain_id_grant_id_pk" PRIMARY KEY("chain_id","grant_id")
);
--> statement-breakpoint
CREATE INDEX "allowance_buys_chain_id_grant_id_at_index" ON "allowance_buys" USING btree ("chain_id","grant_id","at");--> statement-breakpoint
CREATE INDEX "allowance_requests_chain_id_grant_id_status_index" ON "allowance_requests" USING btree ("chain_id","grant_id","status");--> statement-breakpoint
CREATE INDEX "allowance_requests_member_index" ON "allowance_requests" USING btree ("member");--> statement-breakpoint
CREATE INDEX "allowances_sponsor_index" ON "allowances" USING btree ("sponsor");--> statement-breakpoint
CREATE INDEX "allowances_member_index" ON "allowances" USING btree ("member");