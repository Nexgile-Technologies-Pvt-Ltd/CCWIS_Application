CREATE TABLE "finance"."ancillary_payment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"placement_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"provider_ref_id" uuid NOT NULL,
	"payment_type" text NOT NULL,
	"from_on" date NOT NULL,
	"to_on" date NOT NULL,
	"amount_cents" integer NOT NULL,
	"comments" text,
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"levels" text[] NOT NULL,
	"approved_levels" integer DEFAULT 0 NOT NULL,
	"approvals" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"run_id" uuid,
	"submitted_by" uuid,
	"decision_note" text
);
--> statement-breakpoint
ALTER TABLE "finance"."ancillary_payment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "finance"."ancillary_payment" ADD CONSTRAINT "ancillary_payment_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."ancillary_payment" ADD CONSTRAINT "ancillary_payment_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."ancillary_payment" ADD CONSTRAINT "ancillary_payment_placement_id_placement_id_fk" FOREIGN KEY ("placement_id") REFERENCES "casework"."placement"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."ancillary_payment" ADD CONSTRAINT "ancillary_payment_run_id_payment_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "finance"."payment_run"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "ancillary_payment_tenant_isolation" ON "finance"."ancillary_payment" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);