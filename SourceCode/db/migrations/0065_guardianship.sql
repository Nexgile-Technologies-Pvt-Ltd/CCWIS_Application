CREATE TABLE "casework"."guardianship" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"guardian_provider_id" uuid,
	"application_on" date,
	"home_study_on" date,
	"disclosure_on" date,
	"finalised_on" date,
	"withdrawn_reason" text,
	"marital_status" text,
	"relationship" text[] DEFAULT '{}' NOT NULL,
	"jurisdiction" text
);
--> statement-breakpoint
ALTER TABLE "casework"."guardianship" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "casework"."guardianship" ADD CONSTRAINT "guardianship_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."guardianship" ADD CONSTRAINT "guardianship_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."guardianship" ADD CONSTRAINT "guardianship_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "guardianship_tenant_isolation" ON "casework"."guardianship" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);