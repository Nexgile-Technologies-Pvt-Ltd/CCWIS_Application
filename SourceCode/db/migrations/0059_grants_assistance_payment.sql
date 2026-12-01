-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): assistance payments.
GRANT SELECT, INSERT, UPDATE ON finance.assistance_payment TO ccwis_app;--> statement-breakpoint
ALTER TABLE finance.assistance_payment FORCE ROW LEVEL SECURITY;
