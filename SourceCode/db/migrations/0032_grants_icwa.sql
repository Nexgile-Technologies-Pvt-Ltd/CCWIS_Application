-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): icwa schema.
-- ccwis_app reads and writes, never deletes; RLS is forced on every table.
GRANT USAGE ON SCHEMA icwa TO ccwis_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA icwa TO ccwis_app;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA icwa GRANT SELECT, INSERT, UPDATE ON TABLES TO ccwis_app;--> statement-breakpoint
ALTER TABLE icwa.inquiry FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE icwa.tribal_affiliation FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE icwa.determination FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE icwa.notice FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE icwa.notice_recipient FORCE ROW LEVEL SECURITY;
