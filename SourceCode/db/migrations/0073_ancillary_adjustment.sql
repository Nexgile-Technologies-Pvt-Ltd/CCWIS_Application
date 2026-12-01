CREATE TABLE "finance"."ancillary_adjustment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"ancillary_payment_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"provider_ref_id" uuid NOT NULL,
	"amount_cents" integer NOT NULL,
	"reason" text NOT NULL,
	"note" text NOT NULL,
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"run_id" uuid,
	"submitted_by" uuid,
	"decided_by" uuid,
	"decision_note" text
);
--> statement-breakpoint
ALTER TABLE "finance"."ancillary_adjustment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "finance"."ancillary_adjustment" ADD CONSTRAINT "ancillary_adjustment_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."ancillary_adjustment" ADD CONSTRAINT "ancillary_adjustment_ancillary_payment_id_ancillary_payment_id_fk" FOREIGN KEY ("ancillary_payment_id") REFERENCES "finance"."ancillary_payment"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."ancillary_adjustment" ADD CONSTRAINT "ancillary_adjustment_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."ancillary_adjustment" ADD CONSTRAINT "ancillary_adjustment_run_id_payment_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "finance"."payment_run"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "ancillary_adjustment_tenant_isolation" ON "finance"."ancillary_adjustment" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);