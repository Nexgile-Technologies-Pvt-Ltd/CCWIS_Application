ALTER TABLE "court"."legal_custody" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "court"."legal_custody" ADD COLUMN "deleted_reason" text;--> statement-breakpoint
-- Increment 227 (reviewed, hand-written below this line; gap brief ooh-gap-2026-11-05, OOH-D-12).
-- Needs a second human review (engineering-standard §10.1: migrations, authorisation).
--
-- A mistaken legal custody record is deleted with a reason (DM8 soft delete; the application role
-- still has no DELETE on the court schema). The table keeps its tenant isolation policy (0022),
-- forced RLS and grants (0023) and row audit (increment 136); the two new columns are covered by
-- them. The check makes the reason part of the delete, so a value written outside the API cannot
-- delete a record without one.
ALTER TABLE court.legal_custody ADD CONSTRAINT legal_custody_deleted_reason
  CHECK (deleted_at IS NULL OR length(btrim(coalesce(deleted_reason, ''))) > 0);
