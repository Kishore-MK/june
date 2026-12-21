ALTER TABLE "creators" ADD COLUMN "onboarding" jsonb;--> statement-breakpoint
ALTER TABLE "creators" ADD COLUMN "profile_stats" jsonb;--> statement-breakpoint
ALTER TABLE "creators" ADD COLUMN "profile_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "drafts" ADD COLUMN "reel" jsonb;--> statement-breakpoint
ALTER TABLE "drafts" ADD COLUMN "video_url" text;