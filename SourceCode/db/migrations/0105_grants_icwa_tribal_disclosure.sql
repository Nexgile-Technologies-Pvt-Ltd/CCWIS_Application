-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): records shared with tribes (increment 79).
GRANT SELECT, INSERT, UPDATE ON icwa.tribal_disclosure TO ccwis_app;--> statement-breakpoint
ALTER TABLE icwa.tribal_disclosure FORCE ROW LEVEL SECURITY;
