CREATE TABLE "finance"."subsidy_agreement" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"program" text NOT NULL,
	"agreement_type" text,
	"permanency_plan_id" uuid,
	"start_on" date,
	"end_on" date,
	"extended_to" date,
	"provider1_ref_id" uuid,
	"provider2_ref_id" uuid,
	"single_parent" boolean DEFAULT false NOT NULL,
	"signer1_signed_on" date,
	"signer2_signed_on" date,
	"director_signed_on" date,
	"signatures" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"signed_document_uploaded" boolean DEFAULT false NOT NULL,
	"checklist_answers" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"checklist_form_key" text,
	"checklist_form_version" integer,
	"under_appeal" boolean DEFAULT false NOT NULL,
	"offered" boolean DEFAULT false NOT NULL,
	"offer_accepted_on" date,
	"only_if_subsidy_paid" boolean,
	"medical_only" boolean DEFAULT false NOT NULL,
	"placed_from" text,
	"placed_by" text,
	"comments" text,
	"documents" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"ive_determination_id" uuid,
	"origin_case_id" uuid,
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"submitted_by" uuid,
	"submitted_at" timestamp with time zone,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"ended_on" date,
	"end_reason" text,
	CONSTRAINT "subsidy_agreement_program_check" CHECK ("finance"."subsidy_agreement"."program" in ('guardianship', 'adoption')),
	CONSTRAINT "subsidy_agreement_status_check" CHECK ("finance"."subsidy_agreement"."status" in ('incomplete', 'review', 'approved', 'denied', 'ended')),
	CONSTRAINT "subsidy_agreement_dates_check" CHECK ("finance"."subsidy_agreement"."end_on" IS NULL OR "finance"."subsidy_agreement"."start_on" IS NULL OR "finance"."subsidy_agreement"."end_on" >= "finance"."subsidy_agreement"."start_on"),
	CONSTRAINT "subsidy_agreement_extension_check" CHECK ("finance"."subsidy_agreement"."extended_to" IS NULL OR "finance"."subsidy_agreement"."end_on" IS NULL OR "finance"."subsidy_agreement"."extended_to" > "finance"."subsidy_agreement"."end_on")
);--> statement-breakpoint
ALTER TABLE "finance"."subsidy_agreement" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "finance"."subsidy_rate_period" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"agreement_id" uuid NOT NULL,
	"provider_ref_id" uuid,
	"rate_type" text,
	"transaction_on" date,
	"begin_on" date NOT NULL,
	"end_on" date NOT NULL,
	"approved_end_on" date,
	"monthly_cents" integer NOT NULL,
	"negotiated_on" date,
	"approval_on" date,
	"rate_override" boolean DEFAULT false NOT NULL,
	"cap_cents" integer,
	"cap_rule_version" integer,
	"state_office_approved" boolean,
	"state_office_approved_on" date,
	"special_needs" boolean,
	"special_needs_basis" text,
	"relationship" text,
	"notes" text,
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"submitted_by" uuid,
	"submitted_at" timestamp with time zone,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	CONSTRAINT "subsidy_rate_period_status_check" CHECK ("finance"."subsidy_rate_period"."status" in ('incomplete', 'review', 'approved', 'denied')),
	CONSTRAINT "subsidy_rate_period_dates_check" CHECK ("finance"."subsidy_rate_period"."end_on" >= "finance"."subsidy_rate_period"."begin_on"),
	CONSTRAINT "subsidy_rate_period_approved_end_check" CHECK ("finance"."subsidy_rate_period"."approved_end_on" IS NULL OR "finance"."subsidy_rate_period"."approved_end_on" >= "finance"."subsidy_rate_period"."begin_on"),
	CONSTRAINT "subsidy_rate_period_amount_check" CHECK ("finance"."subsidy_rate_period"."monthly_cents" > 0)
);--> statement-breakpoint
ALTER TABLE "finance"."subsidy_rate_period" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "finance"."subsidy_agreement" ADD CONSTRAINT "subsidy_agreement_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."subsidy_agreement" ADD CONSTRAINT "subsidy_agreement_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."subsidy_agreement" ADD CONSTRAINT "subsidy_agreement_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."subsidy_agreement" ADD CONSTRAINT "subsidy_agreement_provider1_ref_id_provider_ref_id_fk" FOREIGN KEY ("provider1_ref_id") REFERENCES "provider"."provider_ref"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."subsidy_agreement" ADD CONSTRAINT "subsidy_agreement_provider2_ref_id_provider_ref_id_fk" FOREIGN KEY ("provider2_ref_id") REFERENCES "provider"."provider_ref"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."subsidy_rate_period" ADD CONSTRAINT "subsidy_rate_period_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."subsidy_rate_period" ADD CONSTRAINT "subsidy_rate_period_agreement_id_subsidy_agreement_id_fk" FOREIGN KEY ("agreement_id") REFERENCES "finance"."subsidy_agreement"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."subsidy_rate_period" ADD CONSTRAINT "subsidy_rate_period_provider_ref_id_provider_ref_id_fk" FOREIGN KEY ("provider_ref_id") REFERENCES "provider"."provider_ref"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "subsidy_agreement_open_uq" ON "finance"."subsidy_agreement" USING btree ("agency_id","child_person_id","program") WHERE "finance"."subsidy_agreement"."status" in ('incomplete', 'review', 'approved');--> statement-breakpoint
CREATE INDEX "subsidy_agreement_case_idx" ON "finance"."subsidy_agreement" USING btree ("case_id");--> statement-breakpoint
CREATE INDEX "subsidy_rate_period_agreement_idx" ON "finance"."subsidy_rate_period" USING btree ("agreement_id","begin_on");--> statement-breakpoint
CREATE POLICY "subsidy_agreement_tenant_isolation" ON "finance"."subsidy_agreement" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "subsidy_rate_period_tenant_isolation" ON "finance"."subsidy_rate_period" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
-- Increment 271 (reviewed, hand-written below this line; ADR-014, decision Q-SUB "video model
-- only"). Needs a second human review (engineering-standard §10.1: migrations and RLS; payments and
-- finance; approvals).
--
-- Numbered 0201 as the GAP/adoption brief reserves it (0198-0200 belong to parallel increments). The
-- journal `when` is later than every existing entry, so the migrator applies it after them whatever
-- order they merge in. While drizzle-kit ran, the colliding snapshots 0182, 0187, 0189, 0191, 0192,
-- 0193, 0194 and 0195 were moved aside and restored afterwards; the generated SQL repeated the 0191
-- (transition_plan) and 0195 (service_plan series) changes, because 0197's snapshot chain skips
-- them, and those statements were removed, so this file holds only the two new tables. Snapshot
-- 0201 follows 0197.
--
-- finance.subsidy_agreement and finance.subsidy_rate_period: the guardianship and adoption subsidy
-- agreement and its rate periods (the Northstar tables stay until increments 272/285). Tenant
-- isolation policies above, forced RLS, grants (ccwis_app reads and writes, never deletes: DM8) and
-- the row audit (increment 136). The signatures column holds drawn signatures (PNG data URLs) as the
-- other signature pads do; nothing in these tables is masked.
GRANT SELECT, INSERT, UPDATE ON finance.subsidy_agreement TO ccwis_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON finance.subsidy_rate_period TO ccwis_app;--> statement-breakpoint
ALTER TABLE finance.subsidy_agreement FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE finance.subsidy_rate_period FORCE ROW LEVEL SECURITY;--> statement-breakpoint
SELECT audit.enable_row_audit('finance.subsidy_agreement');--> statement-breakpoint
SELECT audit.enable_row_audit('finance.subsidy_rate_period');
