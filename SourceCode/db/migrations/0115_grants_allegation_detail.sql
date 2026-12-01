-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): investigation allegation detail (increment 89).
GRANT SELECT, INSERT, UPDATE ON investigation.allegation_detail TO ccwis_app;--> statement-breakpoint
ALTER TABLE investigation.allegation_detail FORCE ROW LEVEL SECURITY;
