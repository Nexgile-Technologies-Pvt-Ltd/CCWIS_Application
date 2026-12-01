CREATE TABLE "icwa"."tribal_disclosure" (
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
	"kind" text NOT NULL,
	"contents" text[] NOT NULL,
	"requested_on" date NOT NULL,
	"due_on" date,
	"transfer_id" uuid,
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"note" text,
	"submitted_by" uuid,
	"decided_by" uuid,
	"decision_note" text,
	"method" text,
	"disclosed_on" date,
	"disclosed_by" uuid,
	"document_ids" uuid[],
	"data_agreement_ref" text
);
--> statement-breakpoint
ALTER TABLE "icwa"."tribal_disclosure" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "icwa"."jurisdiction_transfer" ADD COLUMN "request_method" text;--> statement-breakpoint
ALTER TABLE "icwa"."jurisdiction_transfer" ADD COLUMN "good_cause_reason" text;--> statement-breakpoint
ALTER TABLE "icwa"."tribal_disclosure" ADD CONSTRAINT "tribal_disclosure_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."tribal_disclosure" ADD CONSTRAINT "tribal_disclosure_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."tribal_disclosure" ADD CONSTRAINT "tribal_disclosure_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."tribal_disclosure" ADD CONSTRAINT "tribal_disclosure_transfer_id_jurisdiction_transfer_id_fk" FOREIGN KEY ("transfer_id") REFERENCES "icwa"."jurisdiction_transfer"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "tribal_disclosure_tenant_isolation" ON "icwa"."tribal_disclosure" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);