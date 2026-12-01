-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): case assignment history (increment 120).
GRANT SELECT, INSERT, UPDATE ON workflow.case_assignment TO ccwis_app;--> statement-breakpoint
ALTER TABLE workflow.case_assignment FORCE ROW LEVEL SECURITY;
