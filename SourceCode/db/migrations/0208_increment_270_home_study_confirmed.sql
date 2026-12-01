ALTER TABLE "casework"."guardianship" ADD COLUMN "home_study_confirmed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Increment 270 (reviewed, hand-written below this line): the guardianship closing checklist.
-- Needs a second human review (engineering-standard §10.1: migrations).
--
-- The closing checklist's first item ("Caregiver completed a comprehensive home study") is ticked by
-- the worker when the checklist is saved; the other four items come from the records. The column is
-- NOT NULL with default false, so every existing guardianship reads "not ticked"; one whose closing
-- checklist was already saved (closing_completed_on set) had its home study recorded by date, so it
-- is marked ticked here. No new table: casework.guardianship keeps its tenant isolation policy,
-- grants and row-audit trigger.
UPDATE casework.guardianship SET home_study_confirmed = true WHERE closing_completed_on IS NOT NULL;
