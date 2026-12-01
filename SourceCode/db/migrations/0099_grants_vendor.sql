-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): payment vendors.
GRANT SELECT, INSERT, UPDATE ON finance.vendor TO ccwis_app;--> statement-breakpoint
ALTER TABLE finance.vendor FORCE ROW LEVEL SECURITY;
