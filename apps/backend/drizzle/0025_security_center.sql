-- Settings > Security, the way exchanges do it: an account activity log, the device and place of every signed-in
-- session (each can be signed out on its own), and an anti-phishing code that every Stokd email carries.
--
-- security_events is append-only: a trigger refuses every UPDATE, so an entry, once written, says what happened.
-- Rows are only ever removed with the account (account/erase.ts) or by age (security/events.ts).
CREATE TABLE "security_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"address" text NOT NULL,
	"kind" text NOT NULL,
	"device" text,
	"country" text,
	"detail" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "security_events_address_lower" CHECK ("security_events"."address" = lower("security_events"."address")),
	CONSTRAINT "security_events_kind_format" CHECK ("security_events"."kind" ~ '^[a-z_]{3,40}$'),
	CONSTRAINT "security_events_country_format" CHECK ("security_events"."country" ~ '^[A-Z]{2}$'),
	CONSTRAINT "security_events_device_length" CHECK (char_length("security_events"."device") <= 80),
	CONSTRAINT "security_events_detail_length" CHECK (char_length("security_events"."detail") <= 200)
);
--> statement-breakpoint
CREATE INDEX "security_events_address_created_at_index" ON "security_events" USING btree ("address","created_at");
--> statement-breakpoint
CREATE FUNCTION "security_events_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'security_events is append-only';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "security_events_no_update" BEFORE UPDATE ON "security_events" FOR EACH ROW EXECUTE FUNCTION "security_events_append_only"();
--> statement-breakpoint
-- What a signed-in session was opened on, and from where, copied onto each refresh token of its family.
ALTER TABLE "refresh_tokens" ADD COLUMN "device" text;
--> statement-breakpoint
ALTER TABLE "refresh_tokens" ADD COLUMN "country" text;
--> statement-breakpoint
ALTER TABLE "refresh_tokens" ADD COLUMN "signed_in_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_device_length" CHECK (char_length("refresh_tokens"."device") <= 80);
--> statement-breakpoint
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_country_format" CHECK ("refresh_tokens"."country" ~ '^[A-Z]{2}$');
--> statement-breakpoint
-- Shown at the top of every email Stokd sends this person. An email without it did not come from Stokd.
ALTER TABLE "users" ADD COLUMN "anti_phishing_code" text;
--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_anti_phishing_code_format" CHECK ("users"."anti_phishing_code" ~ '^[A-Za-z0-9]{4,20}$');
