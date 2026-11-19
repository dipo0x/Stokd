CREATE TABLE "revoked_wallets" (
	"address" text PRIMARY KEY NOT NULL,
	"revoked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "revoked_wallets_address_lower" CHECK ("revoked_wallets"."address" = lower("revoked_wallets"."address"))
);
