CREATE TABLE "casework"."case_contact" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"type" text NOT NULL,
	"purpose" text NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"location" text,
	"participant_person_ids" uuid[] NOT NULL,
	"child_seen_alone" boolean DEFAULT false NOT NULL,
	"in_residence" boolean DEFAULT false NOT NULL,
	"narrative" text NOT NULL,
	"editable_until" timestamp with time zone NOT NULL,
	"addendum_of" uuid
);
--> statement-breakpoint
ALTER TABLE "casework"."case_contact" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "casework"."case_contact" ADD CONSTRAINT "case_contact_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."case_contact" ADD CONSTRAINT "case_contact_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "case_contact_tenant_isolation" ON "casework"."case_contact" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);