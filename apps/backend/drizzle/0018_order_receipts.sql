CREATE TABLE "order_receipts" (
	"request_id" text PRIMARY KEY NOT NULL,
	"signed_tx" text,
	"tx_hash" text,
	"signed_at" timestamp with time zone,
	"tries" integer DEFAULT 0 NOT NULL,
	"next_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_error" text,
	"uid" text,
	"token_account" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "order_receipts" ADD CONSTRAINT "order_receipts_request_id_xstock_orders_request_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."xstock_orders"("request_id") ON DELETE cascade ON UPDATE no action;
