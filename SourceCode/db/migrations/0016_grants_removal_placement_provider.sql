-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): provider schema and the
-- new casework tables. ccwis_app reads and writes, never deletes; RLS is forced on every table.
GRANT USAGE ON SCHEMA provider TO ccwis_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA provider TO ccwis_app;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA provider GRANT SELECT, INSERT, UPDATE ON TABLES TO ccwis_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON casework.removal_episode, casework.placement TO ccwis_app;--> statement-breakpoint
ALTER TABLE provider.provider_ref FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE casework.removal_episode FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE casework.placement FORCE ROW LEVEL SECURITY;
