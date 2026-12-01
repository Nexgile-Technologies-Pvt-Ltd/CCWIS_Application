-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): purchase authorizations.
GRANT SELECT, INSERT, UPDATE ON finance.purchase_authorization TO ccwis_app;--> statement-breakpoint
ALTER TABLE finance.purchase_authorization FORCE ROW LEVEL SECURITY;
