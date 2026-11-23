CREATE TABLE "device_pairings" (
	"id" text PRIMARY KEY NOT NULL,
	"secret_hash" text NOT NULL,
	"device" text NOT NULL,
	"address" text,
	"approved_at" timestamp with time zone,
	"declined_at" timestamp with time zone,
	"claimed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "device_pairings_expires_at_index" ON "device_pairings" USING btree ("expires_at");
