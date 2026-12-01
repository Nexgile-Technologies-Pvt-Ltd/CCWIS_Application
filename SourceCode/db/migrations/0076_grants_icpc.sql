-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): icpc schema.
-- ccwis_app reads and writes, never deletes; RLS is forced on every table.
GRANT USAGE ON SCHEMA icpc TO ccwis_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA icpc TO ccwis_app;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA icpc GRANT SELECT, INSERT, UPDATE ON TABLES TO ccwis_app;--> statement-breakpoint
ALTER TABLE icpc.icpc_request FORCE ROW LEVEL SECURITY;
