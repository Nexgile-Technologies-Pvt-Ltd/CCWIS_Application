ALTER TABLE "casework"."permanency_plan" ADD COLUMN "parent1_person_id" uuid;--> statement-breakpoint
ALTER TABLE "casework"."permanency_plan" ADD COLUMN "parent2_person_id" uuid;--> statement-breakpoint
ALTER TABLE "casework"."permanency_review" ADD COLUMN "status" text DEFAULT 'recorded' NOT NULL;--> statement-breakpoint
ALTER TABLE "casework"."permanency_review" ADD COLUMN "workflow_version" integer;--> statement-breakpoint
ALTER TABLE "casework"."permanency_review" ADD COLUMN "submitted_by" uuid;--> statement-breakpoint
ALTER TABLE "casework"."permanency_review" ADD COLUMN "decided_by" uuid;--> statement-breakpoint
ALTER TABLE "casework"."permanency_review" ADD COLUMN "decided_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "casework"."permanency_review" ADD COLUMN "decision_note" text;--> statement-breakpoint
ALTER TABLE "casework"."permanency_plan" ADD CONSTRAINT "permanency_plan_parent1_person_id_person_id_fk" FOREIGN KEY ("parent1_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."permanency_plan" ADD CONSTRAINT "permanency_plan_parent2_person_id_person_id_fk" FOREIGN KEY ("parent2_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Increment 235 (reviewed, hand-written below this line; spec part B, B10; gap part A row 235).
-- Needs a second human review (engineering-standard §10.1: migrations; the review approval is an
-- Approvals change too).
--
-- Numbered 0194: 0188 to 0192 are reserved by increments in flight and 0193 is increment 250's. The
-- journal `when` is later than every existing entry, so the migrator applies it after them whatever
-- order they merge in. drizzle-kit also generated the columns of 0186 (court.legal_custody) and 0187
-- (person.health_record), because their snapshots collide with 0193's parent; those lines were
-- removed here (the snapshot 0194 still holds them, as the schema does).
--
-- The permanency plan gains Parent 1 and Parent 2 (persons of the case; the API checks membership)
-- and the periodic review gains its supervisor step. No new table: permanency_plan and
-- permanency_review keep their tenant isolation policies (0024, 0043), forced RLS and grants (0025)
-- and row audit (0143), which cover the new columns. None is masked: person ids and user ids only.
-- Reviews recorded before 235 had no supervisor step and keep the status 'recorded'.
ALTER TABLE casework.permanency_review DROP CONSTRAINT IF EXISTS permanency_review_status_check;--> statement-breakpoint
ALTER TABLE casework.permanency_review ADD CONSTRAINT permanency_review_status_check
  CHECK (status IN ('recorded', 'submitted', 'approved', 'returned'));
