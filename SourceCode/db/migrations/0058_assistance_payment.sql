CREATE TABLE "finance"."assistance_payment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"agreement_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"payee" text NOT NULL,
	"period_month" date NOT NULL,
	"days" integer NOT NULL,
	"amount_cents" integer NOT NULL,
	"funding_source" text NOT NULL,
	"status" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "finance"."assistance_payment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "finance"."assistance_payment" ADD CONSTRAINT "assistance_payment_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."assistance_payment" ADD CONSTRAINT "assistance_payment_run_id_payment_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "finance"."payment_run"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."assistance_payment" ADD CONSTRAINT "assistance_payment_agreement_id_assistance_agreement_id_fk" FOREIGN KEY ("agreement_id") REFERENCES "finance"."assistance_agreement"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "assistance_payment_run_agreement_uq" ON "finance"."assistance_payment" USING btree ("run_id","agreement_id");--> statement-breakpoint
CREATE POLICY "assistance_payment_tenant_isolation" ON "finance"."assistance_payment" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);