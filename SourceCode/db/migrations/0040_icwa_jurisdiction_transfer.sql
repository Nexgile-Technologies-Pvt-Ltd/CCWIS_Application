CREATE TABLE "icwa"."jurisdiction_transfer" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"tribe" text NOT NULL,
	"requested_by" text NOT NULL,
	"requested_on" date NOT NULL,
	"objected_by" text,
	"objection" text,
	"findings_hearing_id" uuid,
	"findings_on" date,
	"good_cause_to_deny" boolean,
	"findings_note" text,
	"status" text NOT NULL,
	"outcome" text,
	"outcome_on" date,
	"note" text
);
--> statement-breakpoint
ALTER TABLE "icwa"."jurisdiction_transfer" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "icwa"."jurisdiction_transfer" ADD CONSTRAINT "jurisdiction_transfer_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."jurisdiction_transfer" ADD CONSTRAINT "jurisdiction_transfer_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."jurisdiction_transfer" ADD CONSTRAINT "jurisdiction_transfer_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "jurisdiction_transfer_tenant_isolation" ON "icwa"."jurisdiction_transfer" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);