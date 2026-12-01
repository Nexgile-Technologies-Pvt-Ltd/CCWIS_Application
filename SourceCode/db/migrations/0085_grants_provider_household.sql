-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): provider household members.
GRANT SELECT, INSERT, UPDATE ON provider.provider_member TO ccwis_app;--> statement-breakpoint
ALTER TABLE provider.provider_member FORCE ROW LEVEL SECURITY;
