-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): youth credit checks.
GRANT SELECT, INSERT, UPDATE ON casework.credit_check TO ccwis_app;--> statement-breakpoint
ALTER TABLE casework.credit_check FORCE ROW LEVEL SECURITY;
