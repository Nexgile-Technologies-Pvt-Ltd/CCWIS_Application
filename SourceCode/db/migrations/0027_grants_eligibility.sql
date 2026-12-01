-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): eligibility schema.
-- ccwis_app reads and writes, never deletes; RLS is forced on every table.
GRANT USAGE ON SCHEMA eligibility TO ccwis_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA eligibility TO ccwis_app;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA eligibility GRANT SELECT, INSERT, UPDATE ON TABLES TO ccwis_app;--> statement-breakpoint
ALTER TABLE eligibility.ive_determination FORCE ROW LEVEL SECURITY;
