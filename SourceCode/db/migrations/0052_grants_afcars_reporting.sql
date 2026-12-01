-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): reporting schema (AFCARS).
-- ccwis_app reads and writes, never deletes; RLS is forced on every table.
GRANT USAGE ON SCHEMA reporting TO ccwis_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA reporting TO ccwis_app;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA reporting GRANT SELECT, INSERT, UPDATE ON TABLES TO ccwis_app;--> statement-breakpoint
ALTER TABLE reporting.afcars_run FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE reporting.afcars_record FORCE ROW LEVEL SECURITY;
