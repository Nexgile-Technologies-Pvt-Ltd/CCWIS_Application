CREATE TABLE "casework"."adoption" (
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
	"diligent_search_on" date,
	"matching_review_on" date,
	"recruitment" text[] DEFAULT '{}' NOT NULL,
	"adoptive_provider_id" uuid,
	"home_study_approved_on" date,
	"selected_on" date,
	"disclosure_response_id" uuid,
	"disclosure_status" text DEFAULT 'none' NOT NULL,
	"disclosure_note" text,
	"finalised_on" date,
	"withdrawn_reason" text
);
--> statement-breakpoint
ALTER TABLE "casework"."adoption" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "casework"."adoption" ADD CONSTRAINT "adoption_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."adoption" ADD CONSTRAINT "adoption_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."adoption" ADD CONSTRAINT "adoption_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "adoption_tenant_isolation" ON "casework"."adoption" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);