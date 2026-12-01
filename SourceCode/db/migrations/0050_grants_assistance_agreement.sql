-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): Northstar assistance agreements.
GRANT SELECT, INSERT, UPDATE ON finance.assistance_agreement TO ccwis_app;--> statement-breakpoint
ALTER TABLE finance.assistance_agreement FORCE ROW LEVEL SECURITY;
