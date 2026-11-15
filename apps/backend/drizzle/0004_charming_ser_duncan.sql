CREATE TABLE "portfolio_snapshots" (
	"user_id" uuid NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"value" numeric(78, 0) NOT NULL,
	"invested" numeric(78, 0) NOT NULL,
	CONSTRAINT "portfolio_snapshots_user_id_at_pk" PRIMARY KEY("user_id","at")
);
--> statement-breakpoint
ALTER TABLE "portfolio_snapshots" ADD CONSTRAINT "portfolio_snapshots_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "portfolio_snapshots_user_id_at_index" ON "portfolio_snapshots" USING btree ("user_id","at");