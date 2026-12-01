-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): service case assessments (increment 96).
GRANT SELECT, INSERT, UPDATE ON casework.case_assessment TO ccwis_app;--> statement-breakpoint
ALTER TABLE casework.case_assessment FORCE ROW LEVEL SECURITY;
