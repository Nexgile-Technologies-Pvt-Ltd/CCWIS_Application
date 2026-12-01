CREATE SCHEMA "reporting";
--> statement-breakpoint
CREATE TABLE "reporting"."afcars_record" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"record_number" text NOT NULL,
	"elements" jsonb NOT NULL,
	"errors" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "reporting"."afcars_record" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "reporting"."afcars_run" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"record_count" integer DEFAULT 0 NOT NULL,
	"element_summary" jsonb NOT NULL,
	"meets_standard" boolean NOT NULL,
	"rules_ref" text NOT NULL,
	"submitted_by" uuid,
	"decided_by" uuid,
	"decision_note" text
);
--> statement-breakpoint
ALTER TABLE "reporting"."afcars_run" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "casework"."removal_episode" ADD COLUMN "exit_recorded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "reporting"."afcars_record" ADD CONSTRAINT "afcars_record_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reporting"."afcars_record" ADD CONSTRAINT "afcars_record_run_id_afcars_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "reporting"."afcars_run"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reporting"."afcars_record" ADD CONSTRAINT "afcars_record_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reporting"."afcars_run" ADD CONSTRAINT "afcars_run_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "afcars_record_run_child_uq" ON "reporting"."afcars_record" USING btree ("run_id","child_person_id");--> statement-breakpoint
CREATE POLICY "afcars_record_tenant_isolation" ON "reporting"."afcars_record" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "afcars_run_tenant_isolation" ON "reporting"."afcars_run" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);