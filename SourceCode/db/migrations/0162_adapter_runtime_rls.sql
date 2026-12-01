-- Reviewed custom migration (engineering-standard §6.3; increment 167, second-review finding on 0159).
-- The adapter runtime no longer bypasses row-level security: in each agency's transaction the tenant
-- policies return and accept only that agency's rows, so a defect in the worker cannot read another
-- agency's outbox events, configurations, files or exchange log. Finding which agencies have work is
-- done by a separate scheduler role that may read only agency ids and status columns.
ALTER ROLE ccwis_adapter_runtime NOBYPASSRLS;--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ccwis_adapter_scheduler') THEN
    CREATE ROLE ccwis_adapter_scheduler NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS;
  END IF;
END
$$;--> statement-breakpoint
GRANT USAGE ON SCHEMA interfaces TO ccwis_adapter_scheduler;--> statement-breakpoint
GRANT SELECT (agency_id, enabled, enabled_at) ON interfaces.adapter_config TO ccwis_adapter_scheduler;--> statement-breakpoint
GRANT SELECT (agency_id, direction, status, next_attempt_at) ON interfaces.exchange_message TO ccwis_adapter_scheduler;
