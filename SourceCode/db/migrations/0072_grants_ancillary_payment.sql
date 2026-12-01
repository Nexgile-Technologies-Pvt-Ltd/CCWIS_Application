-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): ancillary payments.
GRANT SELECT, INSERT, UPDATE ON finance.ancillary_payment TO ccwis_app;--> statement-breakpoint
ALTER TABLE finance.ancillary_payment FORCE ROW LEVEL SECURITY;
