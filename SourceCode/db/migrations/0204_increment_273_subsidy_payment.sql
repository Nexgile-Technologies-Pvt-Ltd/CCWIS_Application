CREATE TABLE "finance"."subsidy_payment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"agreement_id" uuid NOT NULL,
	"rate_period_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"program" text NOT NULL,
	"provider_ref_id" uuid NOT NULL,
	"period_month" date NOT NULL,
	"service_from" date NOT NULL,
	"service_to" date NOT NULL,
	"days" integer NOT NULL,
	"monthly_cents" integer NOT NULL,
	"daily_rate_cents" integer NOT NULL,
	"amount_cents" integer NOT NULL,
	"funding_source" text NOT NULL,
	"status" text NOT NULL,
	"payment_number" text,
	"detail_number" text,
	CONSTRAINT "subsidy_payment_status_check" CHECK ("finance"."subsidy_payment"."status" in ('draft', 'approved', 'cancelled')),
	CONSTRAINT "subsidy_payment_program_check" CHECK ("finance"."subsidy_payment"."program" in ('guardianship', 'adoption')),
	CONSTRAINT "subsidy_payment_funding_check" CHECK ("finance"."subsidy_payment"."funding_source" in ('title-iv-e', 'state')),
	CONSTRAINT "subsidy_payment_amount_check" CHECK ("finance"."subsidy_payment"."amount_cents" >= 0 AND "finance"."subsidy_payment"."days" > 0),
	CONSTRAINT "subsidy_payment_dates_check" CHECK ("finance"."subsidy_payment"."service_to" >= "finance"."subsidy_payment"."service_from")
);
--> statement-breakpoint
ALTER TABLE "finance"."subsidy_payment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "finance"."subsidy_payment" ADD CONSTRAINT "subsidy_payment_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."subsidy_payment" ADD CONSTRAINT "subsidy_payment_run_id_payment_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "finance"."payment_run"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."subsidy_payment" ADD CONSTRAINT "subsidy_payment_agreement_id_subsidy_agreement_id_fk" FOREIGN KEY ("agreement_id") REFERENCES "finance"."subsidy_agreement"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."subsidy_payment" ADD CONSTRAINT "subsidy_payment_rate_period_id_subsidy_rate_period_id_fk" FOREIGN KEY ("rate_period_id") REFERENCES "finance"."subsidy_rate_period"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."subsidy_payment" ADD CONSTRAINT "subsidy_payment_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."subsidy_payment" ADD CONSTRAINT "subsidy_payment_provider_ref_id_provider_ref_id_fk" FOREIGN KEY ("provider_ref_id") REFERENCES "provider"."provider_ref"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "subsidy_payment_period_month_uq" ON "finance"."subsidy_payment" USING btree ("rate_period_id","period_month") WHERE "finance"."subsidy_payment"."status" <> 'cancelled';--> statement-breakpoint
CREATE INDEX "subsidy_payment_run_idx" ON "finance"."subsidy_payment" USING btree ("run_id");--> statement-breakpoint
CREATE INDEX "subsidy_payment_agreement_idx" ON "finance"."subsidy_payment" USING btree ("agreement_id","period_month");--> statement-breakpoint
CREATE POLICY "subsidy_payment_tenant_isolation" ON "finance"."subsidy_payment" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
-- Increment 273, hand-written below this line (reviewed; ADR-014). Needs a second human review
-- (engineering-standard §10.1: migrations and RLS; payments and finance).
--
-- Generated on top of snapshot 0202 with the colliding snapshots 0182, 0187, 0189, 0191-0195 moved
-- aside and restored; the generated SQL held only the new table. Snapshot 0204 follows 0202.
--
-- finance.subsidy_payment: the payment lines of guardianship and adoption subsidy runs. Tenant
-- isolation policy above, forced RLS, grants (ccwis_app reads and writes, never deletes: DM8) and the
-- row audit (increment 136). The partial unique index makes a rate period's month payable once.
GRANT SELECT, INSERT, UPDATE ON finance.subsidy_payment TO ccwis_app;--> statement-breakpoint
ALTER TABLE finance.subsidy_payment FORCE ROW LEVEL SECURITY;--> statement-breakpoint
SELECT audit.enable_row_audit('finance.subsidy_payment');
