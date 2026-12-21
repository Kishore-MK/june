CREATE TABLE "connect_states" (
	"state_hash" text PRIMARY KEY NOT NULL,
	"creator_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"code_verifier_enc" text NOT NULL,
	"redirect_uri" text NOT NULL,
	"return_to" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "connections" (
	"creator_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"access_token_enc" text NOT NULL,
	"refresh_token_enc" text,
	"expires_at" timestamp with time zone,
	"scope" text,
	"account_label" text,
	"workspace_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "connections_creator_id_provider_pk" PRIMARY KEY("creator_id","provider")
);
--> statement-breakpoint
CREATE TABLE "mcp_clients" (
	"provider" text NOT NULL,
	"redirect_uri" text NOT NULL,
	"client_id" text NOT NULL,
	"client_secret_enc" text,
	"metadata" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mcp_clients_provider_redirect_uri_pk" PRIMARY KEY("provider","redirect_uri")
);
--> statement-breakpoint
ALTER TABLE "drafts" ADD COLUMN "reel_job_id" text;--> statement-breakpoint
ALTER TABLE "drafts" ADD COLUMN "reel_status" text;--> statement-breakpoint
ALTER TABLE "connect_states" ADD CONSTRAINT "connect_states_creator_id_creators_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."creators"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connections" ADD CONSTRAINT "connections_creator_id_creators_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."creators"("id") ON DELETE cascade ON UPDATE no action;