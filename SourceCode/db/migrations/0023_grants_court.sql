-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): court schema.
-- ccwis_app reads and writes, never deletes; RLS is forced on every table.
GRANT USAGE ON SCHEMA court TO ccwis_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA court TO ccwis_app;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA court GRANT SELECT, INSERT, UPDATE ON TABLES TO ccwis_app;--> statement-breakpoint
ALTER TABLE court.legal_action FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE court.hearing FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE court.court_order FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE court.legal_custody FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE court.parental_rights FORCE ROW LEVEL SECURITY;
