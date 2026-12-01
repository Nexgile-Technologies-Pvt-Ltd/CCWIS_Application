CREATE SCHEMA "interfaces";
--> statement-breakpoint
CREATE TABLE "interfaces"."adapter_config" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"adapter_id" text NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"enabled_at" timestamp with time zone,
	"trigger" text DEFAULT 'event' NOT NULL,
	"every_minutes" integer,
	"mapping_version" integer NOT NULL,
	"transport" text NOT NULL,
	"endpoint_name" text NOT NULL,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "interfaces"."adapter_config" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "interfaces"."adapter_cursor" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"adapter_id" text NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "interfaces"."adapter_cursor" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "interfaces"."exchange_attempt" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"attempt_no" integer NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone NOT NULL,
	"outcome" text NOT NULL,
	"error" text,
	"receipt_ref" text
);
--> statement-breakpoint
ALTER TABLE "interfaces"."exchange_attempt" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "interfaces"."exchange_message" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"adapter_id" text NOT NULL,
	"direction" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"source_event_id" uuid,
	"event_name" text,
	"aggregate_id" uuid,
	"status" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"replay_base" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone,
	"last_error" text,
	"dead_letter_reason" text,
	"dead_lettered_at" timestamp with time zone,
	"payload_sha256" text,
	"payload_bytes" integer,
	"mapping_version" integer NOT NULL,
	"transport" text NOT NULL,
	"destination_ref" text,
	"delivered_at" timestamp with time zone,
	"replay_count" integer DEFAULT 0 NOT NULL,
	"last_replayed_by" uuid,
	"last_replayed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "interfaces"."exchange_message" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "interfaces"."inbound_message" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"adapter_id" text NOT NULL,
	"message_type" text NOT NULL,
	"owner_module" text NOT NULL,
	"status" text NOT NULL,
	"body" jsonb,
	"issues" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"handed_off_at" timestamp with time zone,
	"owner_reference" text
);
--> statement-breakpoint
ALTER TABLE "interfaces"."inbound_message" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "interfaces"."outbound_file" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"source_type" text NOT NULL,
	"source_id" uuid NOT NULL,
	"file_name" text NOT NULL,
	"content_type" text NOT NULL,
	"content" text NOT NULL,
	"sha256" text NOT NULL,
	"byte_length" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "interfaces"."outbound_file" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "interfaces"."adapter_config" ADD CONSTRAINT "adapter_config_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interfaces"."adapter_cursor" ADD CONSTRAINT "adapter_cursor_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interfaces"."exchange_attempt" ADD CONSTRAINT "exchange_attempt_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interfaces"."exchange_attempt" ADD CONSTRAINT "exchange_attempt_message_id_exchange_message_id_fk" FOREIGN KEY ("message_id") REFERENCES "interfaces"."exchange_message"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interfaces"."exchange_message" ADD CONSTRAINT "exchange_message_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interfaces"."inbound_message" ADD CONSTRAINT "inbound_message_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interfaces"."inbound_message" ADD CONSTRAINT "inbound_message_message_id_exchange_message_id_fk" FOREIGN KEY ("message_id") REFERENCES "interfaces"."exchange_message"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interfaces"."outbound_file" ADD CONSTRAINT "outbound_file_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "adapter_config_agency_adapter_uq" ON "interfaces"."adapter_config" USING btree ("agency_id","adapter_id");--> statement-breakpoint
CREATE UNIQUE INDEX "adapter_cursor_agency_adapter_uq" ON "interfaces"."adapter_cursor" USING btree ("agency_id","adapter_id");--> statement-breakpoint
CREATE UNIQUE INDEX "exchange_attempt_message_no_uq" ON "interfaces"."exchange_attempt" USING btree ("message_id","attempt_no");--> statement-breakpoint
CREATE UNIQUE INDEX "exchange_message_idempotency_uq" ON "interfaces"."exchange_message" USING btree ("agency_id","adapter_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "exchange_message_due_idx" ON "interfaces"."exchange_message" USING btree ("agency_id","next_attempt_at") WHERE status in ('pending', 'sending', 'retrying');--> statement-breakpoint
CREATE INDEX "exchange_message_log_idx" ON "interfaces"."exchange_message" USING btree ("agency_id","adapter_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "inbound_message_message_uq" ON "interfaces"."inbound_message" USING btree ("message_id");--> statement-breakpoint
CREATE UNIQUE INDEX "outbound_file_source_uq" ON "interfaces"."outbound_file" USING btree ("agency_id","kind","source_id");--> statement-breakpoint
CREATE INDEX "outbox_event_agency_name_time_idx" ON "audit"."outbox_event" USING btree ("agency_id","event_name","occurred_at");--> statement-breakpoint
CREATE POLICY "adapter_config_tenant_isolation" ON "interfaces"."adapter_config" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "adapter_cursor_tenant_isolation" ON "interfaces"."adapter_cursor" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "exchange_attempt_tenant_isolation" ON "interfaces"."exchange_attempt" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "exchange_message_tenant_isolation" ON "interfaces"."exchange_message" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "inbound_message_tenant_isolation" ON "interfaces"."inbound_message" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "outbound_file_tenant_isolation" ON "interfaces"."outbound_file" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
-- Reviewed custom SQL (increment 166; engineering-standard §6.3, §6.5, §6.7; ADR-0007; DM8): ccwis_app
-- reads and writes, never deletes; RLS is forced; every change is captured in the row audit
-- (increment 136), with the frozen file content and the staged inbound body masked.
GRANT USAGE ON SCHEMA interfaces TO ccwis_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA interfaces TO ccwis_app;--> statement-breakpoint
ALTER TABLE interfaces.adapter_config FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE interfaces.adapter_cursor FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE interfaces.outbound_file FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE interfaces.exchange_message FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE interfaces.exchange_attempt FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE interfaces.inbound_message FORCE ROW LEVEL SECURITY;--> statement-breakpoint
SELECT audit.enable_row_audit('interfaces.adapter_config');--> statement-breakpoint
SELECT audit.enable_row_audit('interfaces.adapter_cursor');--> statement-breakpoint
SELECT audit.enable_row_audit('interfaces.outbound_file', ARRAY['content']);--> statement-breakpoint
SELECT audit.enable_row_audit('interfaces.exchange_message');--> statement-breakpoint
SELECT audit.enable_row_audit('interfaces.exchange_attempt');--> statement-breakpoint
SELECT audit.enable_row_audit('interfaces.inbound_message', ARRAY['body']);--> statement-breakpoint
-- The adapter runtime (worker): reads the agencies' outbox events and adapter configurations across
-- tenants and keeps the exchange log. BYPASSRLS is confined by these grants: it cannot change an
-- event, a configuration or a frozen file, and deletes nothing. It sets app.tenant_id in each
-- agency's transaction so the row audit records the agency.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ccwis_adapter_runtime') THEN
    CREATE ROLE ccwis_adapter_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS;
  END IF;
END
$$;--> statement-breakpoint
GRANT USAGE ON SCHEMA audit, interfaces TO ccwis_adapter_runtime;--> statement-breakpoint
GRANT SELECT ON audit.outbox_event TO ccwis_adapter_runtime;--> statement-breakpoint
GRANT SELECT ON interfaces.adapter_config, interfaces.outbound_file TO ccwis_adapter_runtime;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON interfaces.exchange_message, interfaces.exchange_attempt, interfaces.adapter_cursor TO ccwis_adapter_runtime;