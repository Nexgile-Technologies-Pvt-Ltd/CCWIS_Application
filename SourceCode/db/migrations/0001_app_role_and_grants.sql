-- Reviewed custom migration (engineering-standard §6.3, ADR-007).
-- The application connects through ccwis_app, which has no BYPASSRLS and owns nothing, so RLS
-- always applies. Login users are granted membership by the platform (Terraform / Secrets Manager),
-- never by a migration, and no password appears in the repository.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ccwis_app') THEN
    CREATE ROLE ccwis_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END
$$;--> statement-breakpoint
GRANT USAGE ON SCHEMA platform TO ccwis_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA platform TO ccwis_app;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA platform GRANT SELECT, INSERT, UPDATE ON TABLES TO ccwis_app;--> statement-breakpoint
-- Soft delete only (DM8): no DELETE grant. FORCE applies policies to the table owner as well.
ALTER TABLE platform.agency FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE platform.org_unit FORCE ROW LEVEL SECURITY;
