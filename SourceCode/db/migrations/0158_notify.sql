CREATE SCHEMA "notify";
--> statement-breakpoint
CREATE TABLE "notify"."delivery" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"notification_id" uuid,
	"recipient_user_id" uuid NOT NULL,
	"channel" text DEFAULT 'email' NOT NULL,
	"to_address" text NOT NULL,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone,
	"last_error" text,
	"sent_at" timestamp with time zone,
	"dead_lettered_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "notify"."delivery" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "notify"."notification" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"recipient_user_id" uuid NOT NULL,
	"type" text NOT NULL,
	"source" text DEFAULT 'system' NOT NULL,
	"priority" text DEFAULT 'normal' NOT NULL,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"record_type" text,
	"record_id" uuid,
	"record_label" text,
	"link" text NOT NULL,
	"due_at" timestamp with time zone,
	"trigger" text NOT NULL,
	"dedupe_key" text NOT NULL,
	"template_key" text NOT NULL,
	"template_version" integer NOT NULL,
	"rule_ref" text NOT NULL,
	"read_at" timestamp with time zone,
	"dismissed_at" timestamp with time zone,
	"email_state" text
);
--> statement-breakpoint
ALTER TABLE "notify"."notification" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "notify"."preference" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"types" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"quiet_start" text,
	"quiet_end" text
);
--> statement-breakpoint
ALTER TABLE "notify"."preference" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "notify"."delivery" ADD CONSTRAINT "delivery_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notify"."notification" ADD CONSTRAINT "notification_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notify"."preference" ADD CONSTRAINT "preference_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "delivery_pending_idx" ON "notify"."delivery" USING btree ("next_attempt_at") WHERE status = 'pending';--> statement-breakpoint
CREATE INDEX "delivery_notification_idx" ON "notify"."delivery" USING btree ("notification_id");--> statement-breakpoint
CREATE UNIQUE INDEX "notification_dedupe_uq" ON "notify"."notification" USING btree ("agency_id","recipient_user_id","dedupe_key");--> statement-breakpoint
CREATE INDEX "notification_inbox_idx" ON "notify"."notification" USING btree ("recipient_user_id","created_at");--> statement-breakpoint
CREATE INDEX "notification_unread_idx" ON "notify"."notification" USING btree ("recipient_user_id") WHERE read_at is null and dismissed_at is null;--> statement-breakpoint
CREATE INDEX "notification_record_idx" ON "notify"."notification" USING btree ("record_type","record_id");--> statement-breakpoint
CREATE UNIQUE INDEX "preference_user_uq" ON "notify"."preference" USING btree ("agency_id","user_id");--> statement-breakpoint
CREATE POLICY "delivery_tenant_isolation" ON "notify"."delivery" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "notification_tenant_isolation" ON "notify"."notification" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "preference_tenant_isolation" ON "notify"."preference" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
-- Increment 162 (reviewed, hand-written below this line): grants, forced RLS, the e-mail sender
-- role and the row audit. ccwis_app reads and writes, never deletes (a dismissed notification keeps
-- its row). ccwis_notify_sender is the worker's role for the e-mail channel: it reads pending
-- deliveries across tenants and records the outcome; it can change nothing else.
GRANT USAGE ON SCHEMA notify TO ccwis_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA notify TO ccwis_app;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA notify GRANT SELECT, INSERT, UPDATE ON TABLES TO ccwis_app;--> statement-breakpoint
ALTER TABLE notify.notification FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE notify.delivery FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE notify.preference FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ccwis_notify_sender') THEN
    CREATE ROLE ccwis_notify_sender NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS;
  END IF;
END
$$;--> statement-breakpoint
GRANT USAGE ON SCHEMA notify TO ccwis_notify_sender;--> statement-breakpoint
GRANT SELECT ON notify.delivery TO ccwis_notify_sender;--> statement-breakpoint
GRANT UPDATE (status, attempts, next_attempt_at, last_error, sent_at, dead_lettered_at, updated_at) ON notify.delivery TO ccwis_notify_sender;--> statement-breakpoint
-- The recipient's address is not copied into the row audit (it stays on the delivery).
SELECT audit.enable_row_audit('notify.notification');--> statement-breakpoint
SELECT audit.enable_row_audit('notify.delivery', ARRAY['to_address']);--> statement-breakpoint
SELECT audit.enable_row_audit('notify.preference');