CREATE TABLE "eligibility"."assistance_determination" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"bio_case_id" uuid,
	"bio_child_person_id" uuid,
	"program" text NOT NULL,
	"kind" text NOT NULL,
	"period_no" integer DEFAULT 0 NOT NULL,
	"period_start" date,
	"period_end" date,
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"specialist_id" uuid,
	"supervisor_id" uuid,
	"aca_response_id" uuid,
	"caseworker_signature" text,
	"caseworker_signed_on" date,
	"worksheet_response_id" uuid,
	"outcome" text,
	"components" jsonb,
	"rule_refs" text[],
	"outcome_basis" jsonb,
	"determined_at" timestamp with time zone,
	"narrative" text,
	"specialist_signature" text,
	"specialist_signed_on" date,
	"supervisor_signature" text,
	"supervisor_signed_on" date,
	"submitted_by" uuid,
	"decided_by" uuid,
	"decision_note" text
);
--> statement-breakpoint
ALTER TABLE "eligibility"."assistance_determination" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "eligibility"."assistance_determination" ADD CONSTRAINT "assistance_determination_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eligibility"."assistance_determination" ADD CONSTRAINT "assistance_determination_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eligibility"."assistance_determination" ADD CONSTRAINT "assistance_determination_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eligibility"."assistance_determination" ADD CONSTRAINT "assistance_determination_bio_case_id_service_case_id_fk" FOREIGN KEY ("bio_case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eligibility"."assistance_determination" ADD CONSTRAINT "assistance_determination_bio_child_person_id_person_id_fk" FOREIGN KEY ("bio_child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "assistance_determination_uq" ON "eligibility"."assistance_determination" USING btree ("case_id","child_person_id","program","kind","period_no");--> statement-breakpoint
CREATE POLICY "assistance_determination_tenant_isolation" ON "eligibility"."assistance_determination" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
-- Increment 171 (reviewed, hand-written below this line): forced RLS and the row audit. The schema's
-- default privileges (0027) give ccwis_app SELECT, INSERT and UPDATE; nothing is deleted.
ALTER TABLE eligibility.assistance_determination FORCE ROW LEVEL SECURITY;--> statement-breakpoint
SELECT audit.enable_row_audit('eligibility.assistance_determination', ARRAY['specialist_signature', 'supervisor_signature', 'caseworker_signature']);
