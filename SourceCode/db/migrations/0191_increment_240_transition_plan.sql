CREATE TABLE "casework"."transition_plan" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"youth_person_id" uuid NOT NULL,
	"version_no" integer NOT NULL,
	"range_type" text NOT NULL,
	"time_frame" text,
	"period_from" date NOT NULL,
	"period_to" date,
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"sections" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"form_version" integer,
	"snapshot" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"snapshot_at" timestamp with time zone,
	"documents" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"copied_from_id" uuid,
	"supervisor_id" uuid,
	"submitted_by" uuid,
	"submitted_at" timestamp with time zone,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	CONSTRAINT "transition_plan_status_check" CHECK ("casework"."transition_plan"."status" in ('draft', 'submitted', 'approved', 'returned', 'superseded')),
	CONSTRAINT "transition_plan_range_check" CHECK ("casework"."transition_plan"."range_type" in ('period', 'date'))
);
--> statement-breakpoint
ALTER TABLE "casework"."transition_plan" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "casework"."transition_plan" ADD CONSTRAINT "transition_plan_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."transition_plan" ADD CONSTRAINT "transition_plan_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."transition_plan" ADD CONSTRAINT "transition_plan_youth_person_id_person_id_fk" FOREIGN KEY ("youth_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "transition_plan_youth_version" ON "casework"."transition_plan" USING btree ("case_id","youth_person_id","version_no");--> statement-breakpoint
CREATE POLICY "transition_plan_tenant_isolation" ON "casework"."transition_plan" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
-- Increment 240 (reviewed, hand-written below this line; out-of-home spec OOH-47 to OOH-49; spec part
-- B, B14; gap part A row 240). Needs a second human review (engineering-standard §10.1: migrations
-- and RLS; the youth transition plan's supervisor approval is an Approvals change too).
--
-- Numbered 0191 as the gap brief reserves it. The journal `when` is later than every existing entry
-- (0190 included), so the migrator applies it after them whatever order they merge in. While
-- drizzle-kit ran, the snapshots of 0182, 0186 and 0187 (and of 0188, 0189, 0192, 0193 and 0194,
-- whose parents also collide) were moved aside and restored afterwards; the generated SQL repeated
-- the 0188, 0189 and 0192 changes (0190's snapshot predates them), and those repeated statements
-- were removed, so this file holds only the new table. Snapshot 0191 follows 0190.
--
-- casework.transition_plan: one row per youth transition plan version of a youth. Tenant isolation
-- policy above, forced RLS, grants (ccwis_app reads and writes, never deletes) and the row audit.
-- The sections hold the youth's own answers (education, employment, money, health, contacts) and
-- the snapshot holds health information read under the sensitive read; both are case narrative,
-- read under the case read rule. Nothing is masked here; health stays with the person module's rule
-- at read time.
GRANT SELECT, INSERT, UPDATE ON casework.transition_plan TO ccwis_app;--> statement-breakpoint
ALTER TABLE casework.transition_plan FORCE ROW LEVEL SECURITY;--> statement-breakpoint
SELECT audit.enable_row_audit('casework.transition_plan');
