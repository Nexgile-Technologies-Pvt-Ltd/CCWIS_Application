-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): finding notices (increment 101).
GRANT SELECT, INSERT, UPDATE ON investigation.finding_notice TO ccwis_app;--> statement-breakpoint
ALTER TABLE investigation.finding_notice FORCE ROW LEVEL SECURITY;
