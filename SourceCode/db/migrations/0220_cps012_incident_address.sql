ALTER TABLE "intake"."report" ADD COLUMN "incident_address" text;--> statement-breakpoint
-- CPS-012 (client defects 2026-11, hand-written below this line): the allegation screen asks where
-- the alleged incident happened (incident location, existing column) and its street address (new).
-- Needs a second human review (engineering-standard §10.1: migrations).
--
-- Nullable free text: every existing report keeps null, so nothing changes for a report recorded
-- before. intake.report keeps its tenant isolation policy, grants and row audit, which cover the new
-- column. The API limits it to 500 characters; the check repeats that for writes outside the API.
ALTER TABLE intake.report DROP CONSTRAINT IF EXISTS report_incident_address_length;--> statement-breakpoint
ALTER TABLE intake.report ADD CONSTRAINT report_incident_address_length
  CHECK (incident_address IS NULL OR length(incident_address) <= 500);
