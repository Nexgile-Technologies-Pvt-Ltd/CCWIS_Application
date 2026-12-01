CREATE TABLE "casework"."safe_care_plan" (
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
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"pads_response_id" uuid,
	"plan_response_id" uuid,
	"submitted_by" uuid,
	"decided_by" uuid,
	"decision_note" text
);
--> statement-breakpoint
ALTER TABLE "casework"."safe_care_plan" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "casework"."safe_care_plan" ADD CONSTRAINT "safe_care_plan_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."safe_care_plan" ADD CONSTRAINT "safe_care_plan_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."safe_care_plan" ADD CONSTRAINT "safe_care_plan_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "safe_care_plan_child_version_uq" ON "casework"."safe_care_plan" USING btree ("case_id","child_person_id","version_no");--> statement-breakpoint
CREATE POLICY "safe_care_plan_tenant_isolation" ON "casework"."safe_care_plan" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);