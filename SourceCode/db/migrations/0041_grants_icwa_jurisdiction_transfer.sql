-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): ICWA transfers of jurisdiction.
GRANT SELECT, INSERT, UPDATE ON icwa.jurisdiction_transfer TO ccwis_app;--> statement-breakpoint
ALTER TABLE icwa.jurisdiction_transfer FORCE ROW LEVEL SECURITY;
