ALTER TABLE "users" ADD COLUMN "signup_source" text;
--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_signup_source_valid" CHECK ("users"."signup_source" IN ('web', 'ios', 'android'));
