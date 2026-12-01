ALTER TABLE "intake"."allegation" ADD COLUMN "incident_location" text;--> statement-breakpoint
ALTER TABLE "intake"."allegation" ADD COLUMN "incident_address" text;--> statement-breakpoint
-- CPS-038 (client defects 2026-11, hand-written below this line): each allegation records where it
-- happened, since two allegations on one report can happen at different places (for example physical
-- abuse at one home and neglect at another). The report-level incident location and address stay.
-- Needs a second human review (engineering-standard §10.1: migrations).
--
-- Nullable free text: every existing allegation keeps null, so nothing changes for one recorded
-- before. intake.allegation keeps its tenant isolation policy, grants and row audit, which cover the
-- new columns. The API limits them to 500 characters; the checks repeat that for writes outside it.
ALTER TABLE intake.allegation DROP CONSTRAINT IF EXISTS allegation_incident_location_length;--> statement-breakpoint
ALTER TABLE intake.allegation ADD CONSTRAINT allegation_incident_location_length
  CHECK (incident_location IS NULL OR length(incident_location) <= 500);--> statement-breakpoint
ALTER TABLE intake.allegation DROP CONSTRAINT IF EXISTS allegation_incident_address_length;--> statement-breakpoint
ALTER TABLE intake.allegation ADD CONSTRAINT allegation_incident_address_length
  CHECK (incident_address IS NULL OR length(incident_address) <= 500);
