CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_hash" text NOT NULL,
	"creator_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "sessions_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "creators" ALTER COLUMN "monid_key_enc" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "creators" ALTER COLUMN "monid_key_hint" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "creators" ALTER COLUMN "monid_key_lookup" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "creators" ADD COLUMN "name" text;--> statement-breakpoint
ALTER TABLE "creators" ADD COLUMN "username" text;--> statement-breakpoint
ALTER TABLE "creators" ADD COLUMN "password_hash" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_creator_id_creators_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."creators"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sessions_creator_idx" ON "sessions" USING btree ("creator_id");--> statement-breakpoint
ALTER TABLE "creators" ADD CONSTRAINT "creators_username_unique" UNIQUE("username");