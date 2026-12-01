CREATE TABLE "icwa"."active_effort" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"effort_on" date NOT NULL,
	"element" text NOT NULL,
	"description" text NOT NULL,
	"partners" text,
	"family_response" text,
	"outcome" text,
	"contact_id" uuid,
	"sibling_group_id" uuid
);
--> statement-breakpoint
ALTER TABLE "icwa"."active_effort" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "icwa"."active_effort_period" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"period_from" date NOT NULL,
	"period_to" date NOT NULL,
	"status" text NOT NULL,
	"adequacy" text,
	"determined_by" text,
	"hearing_id" uuid,
	"determined_on" date,
	"distinct_from_reasonable" boolean,
	"determination_note" text,
	"completed_on" date
);
--> statement-breakpoint
ALTER TABLE "icwa"."active_effort_period" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "icwa"."emergency_proceeding" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"removal_id" uuid,
	"removed_at" timestamp with time zone NOT NULL,
	"imminent_harm" text,
	"tribe_contact_efforts" text,
	"hearing_due_at" timestamp with time zone NOT NULL,
	"hearing_held_on" date,
	"hearing_id" uuid,
	"ends_by" date NOT NULL,
	"status" text NOT NULL,
	"extended_on" date,
	"extension_note" text,
	"ended_on" date,
	"end_reason" text
);
--> statement-breakpoint
ALTER TABLE "icwa"."emergency_proceeding" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "icwa"."expert_witness" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"full_name" text NOT NULL,
	"tribe" text,
	"organization" text,
	"contact" text,
	"qualification" text NOT NULL,
	"diligent_efforts" text,
	"proceeding" text NOT NULL,
	"hearing_id" uuid,
	"exception_reason" text,
	"testimony_on" date,
	"testimony_summary" text,
	"document_id" uuid
);
--> statement-breakpoint
ALTER TABLE "icwa"."expert_witness" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "icwa"."placement_preference" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"placement_id" uuid,
	"placed_on" date NOT NULL,
	"proceeding" text NOT NULL,
	"order_source" text NOT NULL,
	"tribe_order" text[],
	"category" text NOT NULL,
	"rank" integer,
	"search_on" date,
	"search_note" text,
	"extended_family_considered" boolean DEFAULT false NOT NULL,
	"tribal_home_considered" boolean DEFAULT false NOT NULL,
	"preference_considered" boolean DEFAULT false NOT NULL,
	"deviation" boolean NOT NULL,
	"good_cause" text,
	"good_cause_note" text,
	"court_finding_on" date,
	"tribal_input" text,
	"tribal_input_on" date,
	"tribal_input_note" text
);
--> statement-breakpoint
ALTER TABLE "icwa"."placement_preference" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "icwa"."transfer_review" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"transfer_id" uuid NOT NULL,
	"due_on" date NOT NULL,
	"status" text NOT NULL,
	"held_on" date,
	"hearing_id" uuid,
	"note" text
);
--> statement-breakpoint
ALTER TABLE "icwa"."transfer_review" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "icwa"."voluntary_consent" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"consenting_person_id" uuid NOT NULL,
	"consent_by" text NOT NULL,
	"consent_type" text NOT NULL,
	"consent_on" date NOT NULL,
	"judge" text NOT NULL,
	"court" text NOT NULL,
	"explained_in" text NOT NULL,
	"interpreter_language" text,
	"document_id" uuid,
	"status" text NOT NULL,
	"final_decree_on" date,
	"withdrawn_on" date,
	"child_returned_on" date,
	"note" text
);
--> statement-breakpoint
ALTER TABLE "icwa"."voluntary_consent" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "icwa"."jurisdiction_transfer" ADD COLUMN "ordered_on" date;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "icwa_membership" text;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "icwa_tribe_name" text;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "icwa_legal_notice" text;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "icwa_notified_on" date;--> statement-breakpoint
ALTER TABLE "icwa"."active_effort" ADD CONSTRAINT "active_effort_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."active_effort" ADD CONSTRAINT "active_effort_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."active_effort" ADD CONSTRAINT "active_effort_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."active_effort_period" ADD CONSTRAINT "active_effort_period_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."active_effort_period" ADD CONSTRAINT "active_effort_period_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."active_effort_period" ADD CONSTRAINT "active_effort_period_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."emergency_proceeding" ADD CONSTRAINT "emergency_proceeding_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."emergency_proceeding" ADD CONSTRAINT "emergency_proceeding_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."emergency_proceeding" ADD CONSTRAINT "emergency_proceeding_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."expert_witness" ADD CONSTRAINT "expert_witness_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."expert_witness" ADD CONSTRAINT "expert_witness_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."expert_witness" ADD CONSTRAINT "expert_witness_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."placement_preference" ADD CONSTRAINT "placement_preference_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."placement_preference" ADD CONSTRAINT "placement_preference_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."placement_preference" ADD CONSTRAINT "placement_preference_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."transfer_review" ADD CONSTRAINT "transfer_review_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."transfer_review" ADD CONSTRAINT "transfer_review_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."transfer_review" ADD CONSTRAINT "transfer_review_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."transfer_review" ADD CONSTRAINT "transfer_review_transfer_id_jurisdiction_transfer_id_fk" FOREIGN KEY ("transfer_id") REFERENCES "icwa"."jurisdiction_transfer"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."voluntary_consent" ADD CONSTRAINT "voluntary_consent_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."voluntary_consent" ADD CONSTRAINT "voluntary_consent_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."voluntary_consent" ADD CONSTRAINT "voluntary_consent_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."voluntary_consent" ADD CONSTRAINT "voluntary_consent_consenting_person_id_person_id_fk" FOREIGN KEY ("consenting_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "active_effort_tenant_isolation" ON "icwa"."active_effort" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "active_effort_period_tenant_isolation" ON "icwa"."active_effort_period" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "emergency_proceeding_tenant_isolation" ON "icwa"."emergency_proceeding" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "expert_witness_tenant_isolation" ON "icwa"."expert_witness" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "placement_preference_tenant_isolation" ON "icwa"."placement_preference" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "transfer_review_tenant_isolation" ON "icwa"."transfer_review" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "voluntary_consent_tenant_isolation" ON "icwa"."voluntary_consent" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
-- Increment 179 (reviewed, hand-written below this line): grants, forced RLS and the row audit for
-- the MIFPA court records. ccwis_app reads and writes, never deletes. The new person and transfer
-- columns are covered by those tables' existing policies and row audit.
GRANT SELECT, INSERT, UPDATE ON icwa.active_effort_period, icwa.active_effort, icwa.placement_preference, icwa.expert_witness, icwa.emergency_proceeding, icwa.transfer_review, icwa.voluntary_consent TO ccwis_app;--> statement-breakpoint
ALTER TABLE icwa.active_effort_period FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE icwa.active_effort FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE icwa.placement_preference FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE icwa.expert_witness FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE icwa.emergency_proceeding FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE icwa.transfer_review FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE icwa.voluntary_consent FORCE ROW LEVEL SECURITY;--> statement-breakpoint
SELECT audit.enable_row_audit('icwa.active_effort_period');--> statement-breakpoint
SELECT audit.enable_row_audit('icwa.active_effort');--> statement-breakpoint
SELECT audit.enable_row_audit('icwa.placement_preference');--> statement-breakpoint
SELECT audit.enable_row_audit('icwa.expert_witness');--> statement-breakpoint
SELECT audit.enable_row_audit('icwa.emergency_proceeding');--> statement-breakpoint
SELECT audit.enable_row_audit('icwa.transfer_review');--> statement-breakpoint
SELECT audit.enable_row_audit('icwa.voluntary_consent');