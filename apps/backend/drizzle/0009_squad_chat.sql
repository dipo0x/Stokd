CREATE TABLE "squad_messages" (
	"chain_id" integer NOT NULL,
	"squad_id" numeric(78, 0) NOT NULL,
	"id" bigserial PRIMARY KEY NOT NULL,
	"author" text,
	"kind" text NOT NULL,
	"body" text NOT NULL,
	"mix" jsonb,
	"reply_to" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "squad_messages_chain_id_squad_id_id_index" ON "squad_messages" USING btree ("chain_id","squad_id","id");