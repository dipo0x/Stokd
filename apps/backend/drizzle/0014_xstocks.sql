ALTER TABLE "users" ADD COLUMN "solana_address" text;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_solana_address_unique" UNIQUE("solana_address");--> statement-breakpoint
CREATE TABLE "xstock_orders" (
	"request_id" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"side" text DEFAULT 'buy' NOT NULL,
	"symbol" text NOT NULL,
	"mint" text NOT NULL,
	"amount_in" numeric(78, 0) NOT NULL,
	"amount_out" numeric(78, 0),
	"status" text DEFAULT 'pending' NOT NULL,
	"base_tx" text,
	"solana_tx" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "xstock_orders" ADD CONSTRAINT "xstock_orders_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "xstock_orders_user_id_created_at_index" ON "xstock_orders" USING btree ("user_id","created_at");
