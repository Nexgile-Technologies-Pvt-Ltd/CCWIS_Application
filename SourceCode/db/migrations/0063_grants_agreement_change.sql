-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): agreement changes.
GRANT SELECT, INSERT, UPDATE ON finance.agreement_change TO ccwis_app;--> statement-breakpoint
ALTER TABLE finance.agreement_change FORCE ROW LEVEL SECURITY;
