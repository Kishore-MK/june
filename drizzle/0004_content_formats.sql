ALTER TABLE "creators" ADD COLUMN "content_formats" jsonb;--> statement-breakpoint
ALTER TABLE "creators" ADD COLUMN "last_research" jsonb;--> statement-breakpoint
ALTER TABLE "drafts" ADD COLUMN "format" text;--> statement-breakpoint
ALTER TABLE "drafts" ADD COLUMN "plan" jsonb;--> statement-breakpoint
ALTER TABLE "drafts" ADD COLUMN "media" jsonb;