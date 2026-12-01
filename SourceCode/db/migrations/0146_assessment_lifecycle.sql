ALTER TABLE "casework"."case_assessment" ADD COLUMN "child_person_ids" uuid[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "investigation"."assessment" ADD COLUMN "child_person_ids" uuid[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "investigation"."assessment" ADD COLUMN "submitted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "investigation"."assessment" ADD COLUMN "routed_to" uuid;--> statement-breakpoint
ALTER TABLE "investigation"."assessment" ADD COLUMN "decided_by" uuid;--> statement-breakpoint
ALTER TABLE "investigation"."assessment" ADD COLUMN "decided_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "investigation"."assessment" ADD COLUMN "decision_note" text;--> statement-breakpoint
ALTER TABLE "investigation"."assessment" ADD COLUMN "supervisor_signature" text;--> statement-breakpoint
ALTER TABLE "investigation"."assessment" ADD COLUMN "reviewed_on" date;--> statement-breakpoint
ALTER TABLE "investigation"."assessment" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
-- Increment 147 (reviewed): the child an assessment was for becomes its one covered child; an
-- assessment that is not a draft was submitted when it was created (CPS assessments had no drafts).
UPDATE "investigation"."assessment" SET "child_person_ids" = ARRAY["child_person_id"] WHERE "child_person_id" IS NOT NULL;--> statement-breakpoint
UPDATE "investigation"."assessment" SET "submitted_at" = "created_at" WHERE "status" <> 'draft';--> statement-breakpoint
UPDATE "casework"."case_assessment" SET "child_person_ids" = ARRAY["child_person_id"] WHERE "child_person_id" IS NOT NULL;--> statement-breakpoint
-- The supervisor's drawn signature is not copied into the row audit (it is kept on the record).
SELECT audit.enable_row_audit('investigation.assessment', ARRAY['supervisor_signature']);