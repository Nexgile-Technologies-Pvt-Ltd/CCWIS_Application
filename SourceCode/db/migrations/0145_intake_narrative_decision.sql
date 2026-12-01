ALTER TABLE "intake"."report" ADD COLUMN "narrative_html" text;--> statement-breakpoint
ALTER TABLE "intake"."report" ADD COLUMN "narrative_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "intake"."report" ADD COLUMN "history_clearance_info" text;--> statement-breakpoint
ALTER TABLE "intake"."report" ADD COLUMN "intake_recommendations" jsonb;--> statement-breakpoint
ALTER TABLE "intake"."report" ADD COLUMN "worker_status" text;