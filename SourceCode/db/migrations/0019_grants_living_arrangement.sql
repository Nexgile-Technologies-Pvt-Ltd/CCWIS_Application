-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): casework.living_arrangement.
-- ccwis_app reads and writes, never deletes; RLS is forced.
GRANT SELECT, INSERT, UPDATE ON casework.living_arrangement TO ccwis_app;--> statement-breakpoint
ALTER TABLE casework.living_arrangement FORCE ROW LEVEL SECURITY;
