-- Reviewed custom migration (engineering-standard §6.3, §6.5; ADR-0007; DM3, DM8).
-- ccwis_app: read and write business tables, no DELETE (soft delete only).
-- Audit is append-only for ccwis_app: INSERT and SELECT, never UPDATE or DELETE.
-- ccwis_outbox_publisher: the worker's role; it reads unpublished outbox rows across tenants and
-- marks them published. It may touch nothing else, so BYPASSRLS is confined by its grants.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ccwis_outbox_publisher') THEN
    CREATE ROLE ccwis_outbox_publisher NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS;
  END IF;
END
$$;--> statement-breakpoint
GRANT USAGE ON SCHEMA authz, config, documents, audit TO ccwis_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA authz, config, documents TO ccwis_app;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA authz, config, documents GRANT SELECT, INSERT, UPDATE ON TABLES TO ccwis_app;--> statement-breakpoint
GRANT SELECT, INSERT ON audit.audit_event, audit.outbox_event TO ccwis_app;--> statement-breakpoint
GRANT USAGE ON ALL SEQUENCES IN SCHEMA audit TO ccwis_app;--> statement-breakpoint
GRANT USAGE ON SCHEMA audit TO ccwis_outbox_publisher;--> statement-breakpoint
GRANT SELECT ON audit.outbox_event TO ccwis_outbox_publisher;--> statement-breakpoint
GRANT UPDATE (published_at) ON audit.outbox_event TO ccwis_outbox_publisher;--> statement-breakpoint
ALTER TABLE authz.app_user FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE authz.role FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE authz.role_permission FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE authz.user_role FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE config.configuration_object FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE config.change_package FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE config.configuration_version FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE config.code_value FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE documents.document_category FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE documents.document FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE audit.audit_event FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE audit.outbox_event FORCE ROW LEVEL SECURITY;
