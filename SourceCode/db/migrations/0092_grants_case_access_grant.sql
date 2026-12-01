-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): case access grants.
GRANT SELECT, INSERT, UPDATE ON casework.case_access_grant TO ccwis_app;--> statement-breakpoint
ALTER TABLE casework.case_access_grant FORCE ROW LEVEL SECURITY;
