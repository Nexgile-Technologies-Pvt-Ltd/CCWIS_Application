-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): guardianships.
GRANT SELECT, INSERT, UPDATE ON casework.guardianship TO ccwis_app;--> statement-breakpoint
ALTER TABLE casework.guardianship FORCE ROW LEVEL SECURITY;
