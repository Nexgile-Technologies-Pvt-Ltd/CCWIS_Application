-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): esign schema.
-- ccwis_app reads and writes, never deletes; RLS is forced on every table.
GRANT USAGE ON SCHEMA esign TO ccwis_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA esign TO ccwis_app;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA esign GRANT SELECT, INSERT, UPDATE ON TABLES TO ccwis_app;--> statement-breakpoint
ALTER TABLE esign.signature_envelope FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE esign.signature FORCE ROW LEVEL SECURITY;
