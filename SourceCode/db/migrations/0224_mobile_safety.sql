CREATE TABLE "mobile"."safety_check" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"case_kind" text NOT NULL,
	"case_id" uuid NOT NULL,
	"supervisor_id" uuid,
	"checked_in_at" timestamp with time zone NOT NULL,
	"expected_end_at" timestamp with time zone NOT NULL,
	"checked_out_at" timestamp with time zone,
	"location_consent" boolean DEFAULT false NOT NULL,
	"overdue_alerted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "mobile"."safety_check" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mobile"."safety_emergency" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"activity_id" uuid,
	"called" text,
	"raised_at" timestamp with time zone NOT NULL,
	"supervisor_id" uuid,
	"alerted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "mobile"."safety_emergency" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mobile"."safety_location" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"check_id" uuid,
	"emergency_id" uuid,
	"reason" text NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	"latitude" double precision NOT NULL,
	"longitude" double precision NOT NULL,
	"accuracy_m" double precision,
	CONSTRAINT "safety_location_owner_check" CHECK (check_id is not null or emergency_id is not null)
);
--> statement-breakpoint
ALTER TABLE "mobile"."safety_location" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "mobile"."safety_check" ADD CONSTRAINT "safety_check_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile"."safety_emergency" ADD CONSTRAINT "safety_emergency_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile"."safety_location" ADD CONSTRAINT "safety_location_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile"."safety_location" ADD CONSTRAINT "safety_location_check_id_safety_check_id_fk" FOREIGN KEY ("check_id") REFERENCES "mobile"."safety_check"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile"."safety_location" ADD CONSTRAINT "safety_location_emergency_id_safety_emergency_id_fk" FOREIGN KEY ("emergency_id") REFERENCES "mobile"."safety_emergency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "safety_check_user_idx" ON "mobile"."safety_check" USING btree ("agency_id","user_id","checked_in_at");--> statement-breakpoint
CREATE INDEX "safety_check_supervisor_idx" ON "mobile"."safety_check" USING btree ("agency_id","supervisor_id","checked_out_at");--> statement-breakpoint
CREATE INDEX "safety_check_overdue_idx" ON "mobile"."safety_check" USING btree ("agency_id","expected_end_at") WHERE checked_out_at is null and overdue_alerted_at is null;--> statement-breakpoint
CREATE INDEX "safety_emergency_user_idx" ON "mobile"."safety_emergency" USING btree ("agency_id","user_id");--> statement-breakpoint
CREATE INDEX "safety_location_check_idx" ON "mobile"."safety_location" USING btree ("check_id","recorded_at");--> statement-breakpoint
CREATE INDEX "safety_location_emergency_idx" ON "mobile"."safety_location" USING btree ("emergency_id","recorded_at");--> statement-breakpoint
CREATE POLICY "safety_check_tenant_isolation" ON "mobile"."safety_check" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "safety_emergency_tenant_isolation" ON "mobile"."safety_emergency" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "safety_location_tenant_isolation" ON "mobile"."safety_location" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
-- CCWIS Field mobile app, worker safety (technical documentation §10 C14; MOB-SAFE-01..03,
-- MOB-SEC-11; reviewed, hand-written below this line): grants, forced RLS and the row audit, as for
-- 0223. ccwis_app reads and writes, never deletes (DM8). How long positions are kept and who may see
-- them is decision D22; until it is made nothing is removed. The row audit leaves out the
-- coordinates (they stay on their rows only), so the immutable audit trail never holds a position.
-- An emergency names its visit without a foreign key: it is sent without waiting and may arrive
-- before the check-in. Numbered 0224; the journal `when` is later than every existing entry.
-- drizzle-kit was run on a temporary copy of the migrations holding only the latest snapshot (0223).
GRANT USAGE ON SCHEMA mobile TO ccwis_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON mobile.safety_check, mobile.safety_emergency, mobile.safety_location TO ccwis_app;--> statement-breakpoint
ALTER TABLE mobile.safety_check FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE mobile.safety_emergency FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE mobile.safety_location FORCE ROW LEVEL SECURITY;--> statement-breakpoint
SELECT audit.enable_row_audit('mobile.safety_check');--> statement-breakpoint
SELECT audit.enable_row_audit('mobile.safety_emergency');--> statement-breakpoint
SELECT audit.enable_row_audit('mobile.safety_location', ARRAY['latitude', 'longitude', 'accuracy_m']);
