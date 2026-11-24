ALTER TABLE "passkey_challenges" ADD COLUMN "purpose" text DEFAULT 'login' NOT NULL;--> statement-breakpoint
ALTER TABLE "passkeys" ADD COLUMN "is_wallet" boolean DEFAULT false NOT NULL;
