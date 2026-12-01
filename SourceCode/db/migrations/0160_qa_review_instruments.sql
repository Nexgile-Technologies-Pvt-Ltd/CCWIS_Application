ALTER TABLE "reporting"."qa_cycle" ADD COLUMN "instrument_key" text;--> statement-breakpoint
ALTER TABLE "reporting"."qa_cycle" ADD COLUMN "instrument_version" integer;--> statement-breakpoint
ALTER TABLE "reporting"."qa_cycle" ADD COLUMN "review_workflow_version" integer;--> statement-breakpoint
ALTER TABLE "reporting"."qa_cycle" ADD COLUMN "period_from" date;--> statement-breakpoint
ALTER TABLE "reporting"."qa_cycle" ADD COLUMN "period_to" date;--> statement-breakpoint
ALTER TABLE "reporting"."qa_review" ADD COLUMN "assigned_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "reporting"."qa_review" ADD COLUMN "answers" jsonb;--> statement-breakpoint
ALTER TABLE "reporting"."qa_review" ADD COLUMN "applicability" jsonb;--> statement-breakpoint
ALTER TABLE "reporting"."qa_review" ADD COLUMN "item_ratings" jsonb;--> statement-breakpoint
ALTER TABLE "reporting"."qa_review" ADD COLUMN "outcome_ratings" jsonb;--> statement-breakpoint
ALTER TABLE "reporting"."qa_review" ADD COLUMN "submitted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "reporting"."qa_review" ADD COLUMN "decided_by" uuid;--> statement-breakpoint
ALTER TABLE "reporting"."qa_review" ADD COLUMN "decided_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "reporting"."qa_review" ADD COLUMN "decision_note" text;--> statement-breakpoint
-- Increment 163 (reviewed by hand): a review completed before increment 163 had no second-level
-- review; it counts as approved under the new review workflow. The new columns are covered by the
-- tables' existing RLS policies and row audit.
UPDATE "reporting"."qa_review" SET "status" = 'approved' WHERE "status" = 'completed';