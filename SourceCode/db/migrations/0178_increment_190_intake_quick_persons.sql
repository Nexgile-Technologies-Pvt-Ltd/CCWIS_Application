CREATE TABLE "casework"."case_quick_person" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"deleted_at" timestamp with time zone,
	"intake_card_id" uuid,
	"given_name" text NOT NULL,
	"family_name" text NOT NULL,
	"birth_date" date,
	"age" integer,
	"sex" text,
	"roles" text[] NOT NULL,
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"person_id" uuid,
	"removal_reason" text,
	"decided_by" uuid,
	"decided_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "casework"."case_quick_person" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "intake"."report" ADD COLUMN "supervisor_status" text;--> statement-breakpoint
ALTER TABLE "person"."health_record" ADD COLUMN "medical_condition" text;--> statement-breakpoint
ALTER TABLE "casework"."case_quick_person" ADD CONSTRAINT "case_quick_person_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."case_quick_person" ADD CONSTRAINT "case_quick_person_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."case_quick_person" ADD CONSTRAINT "case_quick_person_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "case_quick_person_tenant_isolation" ON "casework"."case_quick_person" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
-- Increment 190 (reviewed, hand-written below this line): grants, forced RLS and the row audit for
-- the quick person cards on a service case (ROH-27). ccwis_app reads and writes, never deletes. The
-- new report and health record columns are covered by those tables' existing policies and row audit.
GRANT SELECT, INSERT, UPDATE ON casework.case_quick_person TO ccwis_app;--> statement-breakpoint
ALTER TABLE casework.case_quick_person FORCE ROW LEVEL SECURITY;--> statement-breakpoint
SELECT audit.enable_row_audit('casework.case_quick_person');
