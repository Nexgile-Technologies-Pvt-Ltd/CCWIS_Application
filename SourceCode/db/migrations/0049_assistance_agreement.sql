CREATE TABLE "finance"."assistance_agreement" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"program" text NOT NULL,
	"caregiver_name" text NOT NULL,
	"caregiver_provider_id" uuid,
	"assessment_level" text,
	"assessed_on" date,
	"start_on" date,
	"signed_on" date,
	"age_at_start" integer,
	"basic_cents" integer,
	"supplemental_cents" integer,
	"monthly_cents" integer,
	"rate_ref" text,
	"medical_assistance" boolean DEFAULT true NOT NULL,
	"non_recurring_cents" integer DEFAULT 0 NOT NULL,
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"submitted_by" uuid,
	"decided_by" uuid,
	"decision_note" text,
	"ended_on" date,
	"end_reason" text
);
--> statement-breakpoint
ALTER TABLE "finance"."assistance_agreement" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "finance"."assistance_agreement" ADD CONSTRAINT "assistance_agreement_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."assistance_agreement" ADD CONSTRAINT "assistance_agreement_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."assistance_agreement" ADD CONSTRAINT "assistance_agreement_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."assistance_agreement" ADD CONSTRAINT "assistance_agreement_caregiver_provider_id_provider_ref_id_fk" FOREIGN KEY ("caregiver_provider_id") REFERENCES "provider"."provider_ref"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "assistance_agreement_tenant_isolation" ON "finance"."assistance_agreement" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);