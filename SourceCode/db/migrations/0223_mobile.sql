CREATE SCHEMA "mobile";
--> statement-breakpoint
CREATE TABLE "mobile"."briefcase_case" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"case_kind" text NOT NULL,
	"case_id" uuid NOT NULL,
	"action" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mobile"."briefcase_case" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mobile"."device" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"platform" text NOT NULL,
	"os_version" text NOT NULL,
	"app_version" text NOT NULL,
	"model" text,
	"mdm_id" text,
	"push_token" text,
	"posture" jsonb,
	"status" text DEFAULT 'active' NOT NULL,
	"status_changed_at" timestamp with time zone,
	"status_changed_by" uuid,
	"pending_count" integer,
	"registered_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_contact_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mobile"."device" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mobile"."sync_command" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"command_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"type" text NOT NULL,
	"payload_hash" text NOT NULL,
	"result" text NOT NULL,
	"response" jsonb NOT NULL,
	"record_id" uuid,
	"captured_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "mobile"."sync_command" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mobile"."sync_exception" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"command_id" uuid NOT NULL,
	"command_type" text NOT NULL,
	"case_kind" text,
	"case_id" uuid,
	"reason" text NOT NULL,
	"item_encrypted" text,
	"supervisor_action" text,
	"resolved_at" timestamp with time zone,
	"resolved_by" uuid
);
--> statement-breakpoint
ALTER TABLE "mobile"."sync_exception" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "audit"."audit_event" ADD COLUMN "device_id" uuid;--> statement-breakpoint
ALTER TABLE "audit"."audit_event" ADD COLUMN "command_id" uuid;--> statement-breakpoint
ALTER TABLE "audit"."audit_event" ADD COLUMN "captured_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "mobile"."briefcase_case" ADD CONSTRAINT "briefcase_case_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile"."device" ADD CONSTRAINT "device_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile"."sync_command" ADD CONSTRAINT "sync_command_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile"."sync_exception" ADD CONSTRAINT "sync_exception_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "briefcase_case_uq" ON "mobile"."briefcase_case" USING btree ("agency_id","user_id","case_kind","case_id");--> statement-breakpoint
CREATE INDEX "device_user_idx" ON "mobile"."device" USING btree ("agency_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sync_command_command_uq" ON "mobile"."sync_command" USING btree ("agency_id","user_id","command_id");--> statement-breakpoint
CREATE INDEX "sync_command_device_idx" ON "mobile"."sync_command" USING btree ("device_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "sync_exception_command_uq" ON "mobile"."sync_exception" USING btree ("agency_id","user_id","command_id");--> statement-breakpoint
CREATE INDEX "sync_exception_open_idx" ON "mobile"."sync_exception" USING btree ("agency_id","resolved_at");--> statement-breakpoint
CREATE POLICY "briefcase_case_tenant_isolation" ON "mobile"."briefcase_case" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "device_tenant_isolation" ON "mobile"."device" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "sync_command_tenant_isolation" ON "mobile"."sync_command" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "sync_exception_tenant_isolation" ON "mobile"."sync_exception" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
-- CCWIS Field mobile app (technical documentation §6.4, §7, §10 C3 and Figure 13; reviewed,
-- hand-written below this line): grants, forced RLS and the row audit. ccwis_app reads and writes,
-- never deletes (DM8): a revoked device keeps its row, the ledger is the proof that a command was
-- applied once, and a resolved exception keeps its row with resolved_at. The row audit leaves out the
-- push token and the encrypted copy of a refused item (they stay on their rows).
-- The three audit.audit_event columns are null on every entry not made by a mobile sync; the hash
-- chain leaves those null values out, so rows sealed before this migration still verify.
-- Numbered 0223; the journal `when` is later than every existing entry. drizzle-kit was run on a
-- temporary copy of the migrations holding only the latest snapshot (0222), as for 0196.
GRANT USAGE ON SCHEMA mobile TO ccwis_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA mobile TO ccwis_app;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA mobile GRANT SELECT, INSERT, UPDATE ON TABLES TO ccwis_app;--> statement-breakpoint
ALTER TABLE mobile.device FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE mobile.sync_command FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE mobile.sync_exception FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE mobile.briefcase_case FORCE ROW LEVEL SECURITY;--> statement-breakpoint
SELECT audit.enable_row_audit('mobile.device', ARRAY['push_token']);--> statement-breakpoint
SELECT audit.enable_row_audit('mobile.sync_command');--> statement-breakpoint
SELECT audit.enable_row_audit('mobile.sync_exception', ARRAY['item_encrypted']);--> statement-breakpoint
SELECT audit.enable_row_audit('mobile.briefcase_case');
