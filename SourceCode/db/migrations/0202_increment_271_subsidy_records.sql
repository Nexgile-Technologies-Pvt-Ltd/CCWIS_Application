CREATE TABLE "finance"."subsidy_annual_review" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"agreement_id" uuid NOT NULL,
	"review_on" date NOT NULL,
	"form_key" text NOT NULL,
	"form_version" integer NOT NULL,
	"answers" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"completed" boolean DEFAULT false NOT NULL,
	"signer1_signed_on" date,
	"signer2_signed_on" date,
	"director_signed_on" date,
	"signatures" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"submitted_by" uuid,
	"submitted_at" timestamp with time zone,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	CONSTRAINT "subsidy_annual_review_status_check" CHECK ("finance"."subsidy_annual_review"."status" in ('incomplete', 'review', 'approved', 'denied'))
);
--> statement-breakpoint
ALTER TABLE "finance"."subsidy_annual_review" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "finance"."subsidy_change" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"agreement_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"effective_on" date NOT NULL,
	"from_provider_ref_id" uuid,
	"to_provider_ref_id" uuid,
	"extend_to" date,
	"rate_period_id" uuid,
	"reason" text,
	"notes" text,
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"submitted_by" uuid,
	"submitted_at" timestamp with time zone,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	CONSTRAINT "subsidy_change_status_check" CHECK ("finance"."subsidy_change"."status" in ('incomplete', 'review', 'approved', 'denied')),
	CONSTRAINT "subsidy_change_kind_check" CHECK ("finance"."subsidy_change"."kind" in ('switch-payee', 'extension')),
	CONSTRAINT "subsidy_change_values_check" CHECK (("finance"."subsidy_change"."kind" = 'extension' AND "finance"."subsidy_change"."extend_to" IS NOT NULL) OR ("finance"."subsidy_change"."kind" = 'switch-payee' AND "finance"."subsidy_change"."to_provider_ref_id" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "finance"."subsidy_change" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "finance"."subsidy_suspension" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"agreement_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"from_on" date NOT NULL,
	"to_on" date,
	"approved_from_on" date,
	"approved_to_on" date,
	"notes" text,
	"source" text NOT NULL,
	"removal_id" uuid,
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"submitted_by" uuid,
	"submitted_at" timestamp with time zone,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	CONSTRAINT "subsidy_suspension_status_check" CHECK ("finance"."subsidy_suspension"."status" in ('incomplete', 'review', 'approved', 'denied')),
	CONSTRAINT "subsidy_suspension_source_check" CHECK ("finance"."subsidy_suspension"."source" in ('system', 'worker')),
	CONSTRAINT "subsidy_suspension_dates_check" CHECK ("finance"."subsidy_suspension"."to_on" IS NULL OR "finance"."subsidy_suspension"."to_on" >= "finance"."subsidy_suspension"."from_on"),
	CONSTRAINT "subsidy_suspension_approved_dates_check" CHECK ("finance"."subsidy_suspension"."approved_to_on" IS NULL OR "finance"."subsidy_suspension"."approved_from_on" IS NULL OR "finance"."subsidy_suspension"."approved_to_on" >= "finance"."subsidy_suspension"."approved_from_on")
);
--> statement-breakpoint
ALTER TABLE "finance"."subsidy_suspension" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "finance"."subsidy_annual_review" ADD CONSTRAINT "subsidy_annual_review_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."subsidy_annual_review" ADD CONSTRAINT "subsidy_annual_review_agreement_id_subsidy_agreement_id_fk" FOREIGN KEY ("agreement_id") REFERENCES "finance"."subsidy_agreement"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."subsidy_change" ADD CONSTRAINT "subsidy_change_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."subsidy_change" ADD CONSTRAINT "subsidy_change_agreement_id_subsidy_agreement_id_fk" FOREIGN KEY ("agreement_id") REFERENCES "finance"."subsidy_agreement"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."subsidy_change" ADD CONSTRAINT "subsidy_change_from_provider_ref_id_provider_ref_id_fk" FOREIGN KEY ("from_provider_ref_id") REFERENCES "provider"."provider_ref"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."subsidy_change" ADD CONSTRAINT "subsidy_change_to_provider_ref_id_provider_ref_id_fk" FOREIGN KEY ("to_provider_ref_id") REFERENCES "provider"."provider_ref"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."subsidy_change" ADD CONSTRAINT "subsidy_change_rate_period_id_subsidy_rate_period_id_fk" FOREIGN KEY ("rate_period_id") REFERENCES "finance"."subsidy_rate_period"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."subsidy_suspension" ADD CONSTRAINT "subsidy_suspension_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."subsidy_suspension" ADD CONSTRAINT "subsidy_suspension_agreement_id_subsidy_agreement_id_fk" FOREIGN KEY ("agreement_id") REFERENCES "finance"."subsidy_agreement"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "subsidy_annual_review_agreement_idx" ON "finance"."subsidy_annual_review" USING btree ("agreement_id","review_on");--> statement-breakpoint
CREATE INDEX "subsidy_change_agreement_idx" ON "finance"."subsidy_change" USING btree ("agreement_id");--> statement-breakpoint
CREATE INDEX "subsidy_suspension_agreement_idx" ON "finance"."subsidy_suspension" USING btree ("agreement_id");--> statement-breakpoint
CREATE POLICY "subsidy_annual_review_tenant_isolation" ON "finance"."subsidy_annual_review" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "subsidy_change_tenant_isolation" ON "finance"."subsidy_change" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "subsidy_suspension_tenant_isolation" ON "finance"."subsidy_suspension" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
-- Increment 271, part 2 (reviewed, hand-written below this line; ADR-014). Needs a second human
-- review (engineering-standard §10.1: migrations and RLS; payments and finance; approvals).
--
-- Generated on top of snapshot 0201 with the same colliding snapshots moved aside and restored; the
-- generated SQL held only the three new tables. Snapshot 0202 follows 0201.
--
-- finance.subsidy_annual_review, finance.subsidy_suspension and finance.subsidy_change: the records
-- under an agreement in effect. Tenant isolation policies above, forced RLS, grants (ccwis_app reads
-- and writes, never deletes: DM8) and the row audit (increment 136).
GRANT SELECT, INSERT, UPDATE ON finance.subsidy_annual_review TO ccwis_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON finance.subsidy_suspension TO ccwis_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON finance.subsidy_change TO ccwis_app;--> statement-breakpoint
ALTER TABLE finance.subsidy_annual_review FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE finance.subsidy_suspension FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE finance.subsidy_change FORCE ROW LEVEL SECURITY;--> statement-breakpoint
SELECT audit.enable_row_audit('finance.subsidy_annual_review');--> statement-breakpoint
SELECT audit.enable_row_audit('finance.subsidy_suspension');--> statement-breakpoint
SELECT audit.enable_row_audit('finance.subsidy_change');
