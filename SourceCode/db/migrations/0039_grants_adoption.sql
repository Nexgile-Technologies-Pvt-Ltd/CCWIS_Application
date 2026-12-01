-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): adoptions.
GRANT SELECT, INSERT, UPDATE ON casework.adoption TO ccwis_app;--> statement-breakpoint
ALTER TABLE casework.adoption FORCE ROW LEVEL SECURITY;
