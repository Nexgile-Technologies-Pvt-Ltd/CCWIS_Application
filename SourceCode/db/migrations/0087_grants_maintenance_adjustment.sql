-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): maintenance payment adjustments.
GRANT SELECT, INSERT, UPDATE ON finance.maintenance_adjustment TO ccwis_app;--> statement-breakpoint
ALTER TABLE finance.maintenance_adjustment FORCE ROW LEVEL SECURITY;
