CREATE TABLE "relay_intents" (
	"request_id" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"mint" text NOT NULL,
	"amount_in" numeric(78, 0) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "relay_intents_request_id_format" CHECK ("relay_intents"."request_id" ~ '^0x[0-9a-f]{64}$'),
	CONSTRAINT "relay_intents_amount_in_nonneg" CHECK ("relay_intents"."amount_in" >= 0)
);
--> statement-breakpoint
ALTER TABLE "relay_intents" ADD CONSTRAINT "relay_intents_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "relay_intents_created_at_index" ON "relay_intents" USING btree ("created_at");
