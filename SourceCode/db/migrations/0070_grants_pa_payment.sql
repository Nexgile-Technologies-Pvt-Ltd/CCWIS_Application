-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): purchase authorization payments.
GRANT SELECT, INSERT, UPDATE ON finance.pa_payment TO ccwis_app;--> statement-breakpoint
ALTER TABLE finance.pa_payment FORCE ROW LEVEL SECURITY;
