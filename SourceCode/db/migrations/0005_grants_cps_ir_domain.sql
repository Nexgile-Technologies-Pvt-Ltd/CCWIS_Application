-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): CPS-IR domain schemas.
-- ccwis_app reads and writes, never deletes (soft delete); RLS is forced on every table.
GRANT USAGE ON SCHEMA person, intake, investigation, workflow, forms TO ccwis_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA person, intake, investigation, workflow, forms TO ccwis_app;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA person, intake, investigation, workflow, forms GRANT SELECT, INSERT, UPDATE ON TABLES TO ccwis_app;--> statement-breakpoint
ALTER TABLE person.person FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE person.relationship FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE intake.report FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE intake.report_participant FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE intake.allegation FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE investigation.investigation FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE investigation.participant FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE investigation.contact FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE investigation.assessment FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE investigation.allegation_finding FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE investigation.case_request FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE investigation.appeal FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE workflow.approval_request FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE workflow.timer FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE forms.form_response FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE forms.form_response_item FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- Report and case numbers: per-agency sequences would need dynamic DDL; a counter table under RLS does the job.
CREATE TABLE intake.number_sequence (
  agency_id uuid NOT NULL,
  name text NOT NULL,
  next_value bigint NOT NULL DEFAULT 1,
  PRIMARY KEY (agency_id, name)
);--> statement-breakpoint
ALTER TABLE intake.number_sequence ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE intake.number_sequence FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY number_sequence_tenant_isolation ON intake.number_sequence FOR ALL
  USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON intake.number_sequence TO ccwis_app;
