-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): ancillary payment adjustments.
GRANT SELECT, INSERT, UPDATE ON finance.ancillary_adjustment TO ccwis_app;--> statement-breakpoint
ALTER TABLE finance.ancillary_adjustment FORCE ROW LEVEL SECURITY;
