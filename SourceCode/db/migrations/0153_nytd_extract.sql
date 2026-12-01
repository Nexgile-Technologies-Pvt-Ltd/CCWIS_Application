CREATE TABLE "reporting"."nytd_record" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"case_id" uuid,
	"record_number" text NOT NULL,
	"populations" text[] NOT NULL,
	"elements" jsonb NOT NULL,
	"errors" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "reporting"."nytd_record" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "reporting"."nytd_run" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"due_on" date NOT NULL,
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"record_count" integer DEFAULT 0 NOT NULL,
	"population_counts" jsonb NOT NULL,
	"element_summary" jsonb NOT NULL,
	"participation" jsonb NOT NULL,
	"meets_standard" boolean NOT NULL,
	"rules_ref" text NOT NULL,
	"submitted_by" uuid,
	"decided_by" uuid,
	"decision_note" text
);
--> statement-breakpoint
ALTER TABLE "reporting"."nytd_run" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "reporting"."nytd_record" ADD CONSTRAINT "nytd_record_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reporting"."nytd_record" ADD CONSTRAINT "nytd_record_run_id_nytd_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "reporting"."nytd_run"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reporting"."nytd_record" ADD CONSTRAINT "nytd_record_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reporting"."nytd_run" ADD CONSTRAINT "nytd_run_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "nytd_record_run_person_uq" ON "reporting"."nytd_record" USING btree ("run_id","person_id");--> statement-breakpoint
CREATE POLICY "nytd_record_tenant_isolation" ON "reporting"."nytd_record" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "nytd_run_tenant_isolation" ON "reporting"."nytd_run" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
-- Reviewed custom SQL (increment 159; engineering-standard §6.3; ADR-0007; DM8): ccwis_app reads and
-- writes, never deletes; RLS is forced; every change is captured in the row audit (increment 136).
GRANT SELECT, INSERT, UPDATE ON reporting.nytd_run, reporting.nytd_record TO ccwis_app;--> statement-breakpoint
ALTER TABLE reporting.nytd_run FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE reporting.nytd_record FORCE ROW LEVEL SECURITY;--> statement-breakpoint
SELECT audit.enable_row_audit('reporting.nytd_run');--> statement-breakpoint
SELECT audit.enable_row_audit('reporting.nytd_record');