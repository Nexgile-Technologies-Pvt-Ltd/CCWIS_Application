-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): MIFPA early notices (increment 80).
GRANT SELECT, INSERT, UPDATE ON icwa.early_notice TO ccwis_app;--> statement-breakpoint
ALTER TABLE icwa.early_notice FORCE ROW LEVEL SECURITY;
