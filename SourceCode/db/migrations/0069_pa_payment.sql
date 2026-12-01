CREATE TABLE "finance"."pa_payment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"purchase_authorization_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"vendor" text NOT NULL,
	"invoice_number" text NOT NULL,
	"invoice_on" date NOT NULL,
	"service_on" date NOT NULL,
	"amount_cents" integer NOT NULL,
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"run_id" uuid,
	"submitted_by" uuid,
	"decided_by" uuid,
	"decision_note" text
);
--> statement-breakpoint
ALTER TABLE "finance"."pa_payment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "finance"."pa_payment" ADD CONSTRAINT "pa_payment_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."pa_payment" ADD CONSTRAINT "pa_payment_purchase_authorization_id_purchase_authorization_id_fk" FOREIGN KEY ("purchase_authorization_id") REFERENCES "finance"."purchase_authorization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."pa_payment" ADD CONSTRAINT "pa_payment_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."pa_payment" ADD CONSTRAINT "pa_payment_run_id_payment_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "finance"."payment_run"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pa_payment_invoice_uq" ON "finance"."pa_payment" USING btree ("agency_id","vendor","invoice_number") WHERE status <> 'returned';--> statement-breakpoint
CREATE POLICY "pa_payment_tenant_isolation" ON "finance"."pa_payment" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);