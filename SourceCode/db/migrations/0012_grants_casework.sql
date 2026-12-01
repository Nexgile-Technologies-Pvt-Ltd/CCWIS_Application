-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): casework schema.
-- ccwis_app reads and writes, never deletes (soft delete); RLS is forced on every table.
GRANT USAGE ON SCHEMA casework TO ccwis_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA casework TO ccwis_app;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA casework GRANT SELECT, INSERT, UPDATE ON TABLES TO ccwis_app;--> statement-breakpoint
ALTER TABLE casework.service_case FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE casework.case_member FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE casework.service_plan FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE casework.plan_item FORCE ROW LEVEL SECURITY;
