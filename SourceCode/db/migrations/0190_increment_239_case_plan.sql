CREATE TABLE "casework"."case_plan" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"version_no" integer NOT NULL,
	"time_frame" text NOT NULL,
	"period_from" date,
	"period_to" date,
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"answers" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"form_version" integer,
	"snapshot" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"snapshot_at" timestamp with time zone,
	"submitted_by" uuid,
	"submitted_at" timestamp with time zone,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"review_due_on" date,
	CONSTRAINT "case_plan_status_check" CHECK ("casework"."case_plan"."status" in ('draft', 'submitted', 'approved', 'returned', 'superseded'))
);
--> statement-breakpoint
ALTER TABLE "casework"."case_plan" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "casework"."case_plan" ADD CONSTRAINT "case_plan_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."case_plan" ADD CONSTRAINT "case_plan_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."case_plan" ADD CONSTRAINT "case_plan_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "case_plan_child_version" ON "casework"."case_plan" USING btree ("case_id","child_person_id","version_no");--> statement-breakpoint
CREATE POLICY "case_plan_tenant_isolation" ON "casework"."case_plan" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
-- Increment 239 (reviewed, hand-written below this line; out-of-home spec OOH-45, OOH-46; gap part A
-- row 239). Needs a second human review (engineering-standard §10.1: migrations and RLS; the case
-- plan's supervisor approval is an Approvals change too).
--
-- Numbered 0190 as the gap brief reserves it. The journal `when` is later than every existing entry
-- (0194 included), so the migrator applies it after them whatever order they merge in. The snapshots
-- of 0182, 0186 and 0187 were moved aside while drizzle-kit ran (their parents collide), so the
-- generated SQL holds only the new table; the snapshot 0190 follows 0194.
--
-- casework.case_plan: one row per case plan version of a child. Tenant isolation policy above,
-- forced RLS, grants (ccwis_app reads and writes, never deletes) and the row audit. The answers and
-- the snapshot of the automatic sections are case narrative, read under the case read rule; nothing
-- is masked (no identifiers beyond person and user ids).
GRANT SELECT, INSERT, UPDATE ON casework.case_plan TO ccwis_app;--> statement-breakpoint
ALTER TABLE casework.case_plan FORCE ROW LEVEL SECURITY;--> statement-breakpoint
SELECT audit.enable_row_audit('casework.case_plan');