-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): scheduled job runs.
GRANT SELECT, INSERT, UPDATE ON workflow.job_run TO ccwis_app;--> statement-breakpoint
ALTER TABLE workflow.job_run FORCE ROW LEVEL SECURITY;
