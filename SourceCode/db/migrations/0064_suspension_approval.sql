ALTER TABLE "finance"."assistance_suspension" ADD COLUMN "status" text DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE "finance"."assistance_suspension" ADD COLUMN "workflow_version" integer;--> statement-breakpoint
ALTER TABLE "finance"."assistance_suspension" ADD COLUMN "submitted_by" uuid;--> statement-breakpoint
ALTER TABLE "finance"."assistance_suspension" ADD COLUMN "decided_by" uuid;--> statement-breakpoint
ALTER TABLE "finance"."assistance_suspension" ADD COLUMN "decision_note" text;