ALTER TABLE "users" ADD COLUMN "pin_hash" text;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "pin_tries" integer DEFAULT 0 NOT NULL;
