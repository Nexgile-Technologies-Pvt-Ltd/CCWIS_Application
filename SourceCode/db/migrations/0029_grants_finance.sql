-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): finance schema.
-- ccwis_app reads and writes, never deletes; RLS is forced on every table.
GRANT USAGE ON SCHEMA finance TO ccwis_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA finance TO ccwis_app;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA finance GRANT SELECT, INSERT, UPDATE ON TABLES TO ccwis_app;--> statement-breakpoint
ALTER TABLE finance.placement_validation FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE finance.payment_run FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE finance.payment FORCE ROW LEVEL SECURITY;
