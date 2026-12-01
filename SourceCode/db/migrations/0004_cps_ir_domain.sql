-- Reviewed: drizzle-kit 0.31 emitted the timer_status enum unqualified on workflow.timer.status; corrected to "workflow"."timer_status".
CREATE SCHEMA "forms";
--> statement-breakpoint
CREATE SCHEMA "intake";
--> statement-breakpoint
CREATE SCHEMA "investigation";
--> statement-breakpoint
CREATE SCHEMA "person";
--> statement-breakpoint
CREATE SCHEMA "workflow";
--> statement-breakpoint
CREATE TYPE "workflow"."approval_status" AS ENUM('pending', 'approved', 'returned', 'cancelled');--> statement-breakpoint
CREATE TYPE "workflow"."timer_status" AS ENUM('open', 'satisfied', 'overdue', 'cancelled');--> statement-breakpoint
CREATE TABLE "forms"."form_response" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"form_key" text NOT NULL,
	"form_version" integer NOT NULL,
	"subject_type" text NOT NULL,
	"subject_id" uuid NOT NULL,
	"completed_by" uuid,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "forms"."form_response" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "forms"."form_response_item" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"response_id" uuid NOT NULL,
	"field_key" text NOT NULL,
	"value_text" text,
	"value_number" numeric,
	"value_date" date,
	"value_bool" boolean
);
--> statement-breakpoint
ALTER TABLE "forms"."form_response_item" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "intake"."allegation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"deleted_at" timestamp with time zone,
	"agency_id" uuid NOT NULL,
	"report_id" uuid NOT NULL,
	"victim_participant_id" uuid NOT NULL,
	"maltreator_participant_id" uuid NOT NULL,
	"type" text NOT NULL,
	"incident_date" date,
	"injury_details" text
);
--> statement-breakpoint
ALTER TABLE "intake"."allegation" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "intake"."report" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"deleted_at" timestamp with time zone,
	"agency_id" uuid NOT NULL,
	"report_number" text NOT NULL,
	"status" text NOT NULL,
	"workflow_key" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	"channel" text NOT NULL,
	"reporter_name" text,
	"reporter_relationship" text,
	"reporter_mandated" boolean DEFAULT false NOT NULL,
	"anonymous" boolean DEFAULT false NOT NULL,
	"incident_date" date,
	"incident_location" text,
	"county" text,
	"narrative" text,
	"immediate_criteria" text[] DEFAULT '{}' NOT NULL,
	"child_fatality" boolean DEFAULT false NOT NULL,
	"trafficking_concern" boolean DEFAULT false NOT NULL,
	"provider_involved" boolean DEFAULT false NOT NULL,
	"screener_id" uuid NOT NULL,
	"submitted_at" timestamp with time zone,
	"submitted_delay_reason" text,
	"recommended_pathway" text,
	"recommended_response_hours" integer,
	"screening_rule_ref" text,
	"decision" text,
	"pathway" text,
	"response_hours" integer,
	"decision_reason" text,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"investigation_id" uuid
);
--> statement-breakpoint
ALTER TABLE "intake"."report" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "intake"."report_participant" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"deleted_at" timestamp with time zone,
	"agency_id" uuid NOT NULL,
	"report_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"roles" text[] NOT NULL,
	"relationship_to_victim" text
);
--> statement-breakpoint
ALTER TABLE "intake"."report_participant" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "investigation"."allegation_finding" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"investigation_id" uuid NOT NULL,
	"allegation_id" uuid NOT NULL,
	"finding" text NOT NULL,
	"rationale" text NOT NULL,
	"finding_date" date NOT NULL
);
--> statement-breakpoint
ALTER TABLE "investigation"."allegation_finding" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "investigation"."appeal" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"investigation_id" uuid NOT NULL,
	"status" text NOT NULL,
	"appellant" text NOT NULL,
	"received_on" date NOT NULL,
	"grounds" text NOT NULL,
	"decision" text,
	"decision_note" text,
	"expungement_action" text,
	"decided_by" uuid,
	"decided_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "investigation"."appeal" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "investigation"."assessment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"investigation_id" uuid NOT NULL,
	"type" text NOT NULL,
	"child_person_id" uuid,
	"form_response_id" uuid NOT NULL,
	"result" text,
	"status" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "investigation"."assessment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "investigation"."case_request" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"investigation_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"status" text NOT NULL,
	"reason_code" text,
	"note" text NOT NULL,
	"from_value" text,
	"to_value" text
);
--> statement-breakpoint
ALTER TABLE "investigation"."case_request" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "investigation"."contact" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"investigation_id" uuid NOT NULL,
	"type" text NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"location" text,
	"participant_person_ids" uuid[] NOT NULL,
	"child_seen_alone" boolean DEFAULT false NOT NULL,
	"narrative" text NOT NULL,
	"editable_until" timestamp with time zone NOT NULL,
	"addendum_of" uuid
);
--> statement-breakpoint
ALTER TABLE "investigation"."contact" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "investigation"."investigation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"deleted_at" timestamp with time zone,
	"agency_id" uuid NOT NULL,
	"case_number" text NOT NULL,
	"report_id" uuid NOT NULL,
	"status" text NOT NULL,
	"workflow_key" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"pathway" text NOT NULL,
	"worker_id" uuid NOT NULL,
	"supervisor_id" uuid NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"disposition" text,
	"delayed_closure_reason" text,
	"completion_note" text,
	"completed_at" timestamp with time zone,
	"cancelled_reason" text,
	"appeal_worker_id" uuid,
	"expungement_eligible_on" date,
	"expungement_rule_ref" text
);
--> statement-breakpoint
ALTER TABLE "investigation"."investigation" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "investigation"."participant" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"investigation_id" uuid NOT NULL,
	"deleted_at" timestamp with time zone,
	"person_id" uuid NOT NULL,
	"roles" text[] NOT NULL
);
--> statement-breakpoint
ALTER TABLE "investigation"."participant" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "person"."person" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"deleted_at" timestamp with time zone,
	"agency_id" uuid NOT NULL,
	"person_number" text NOT NULL,
	"given_name" text NOT NULL,
	"family_name" text NOT NULL,
	"birth_date" date,
	"birth_date_estimated" boolean DEFAULT false NOT NULL,
	"sex" text,
	"phone" text,
	"address_line" text,
	"city" text,
	"county" text
);
--> statement-breakpoint
ALTER TABLE "person"."person" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "person"."relationship" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"deleted_at" timestamp with time zone,
	"agency_id" uuid NOT NULL,
	"person_a_id" uuid NOT NULL,
	"person_b_id" uuid NOT NULL,
	"type" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "person"."relationship" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "workflow"."approval_request" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"subject_type" text NOT NULL,
	"subject_id" uuid NOT NULL,
	"record_type" text NOT NULL,
	"record_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"submitted_by" uuid NOT NULL,
	"submitted_at" timestamp with time zone NOT NULL,
	"due_at" timestamp with time zone,
	"status" "workflow"."approval_status" DEFAULT 'pending' NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"decision" text,
	"note" text
);
--> statement-breakpoint
ALTER TABLE "workflow"."approval_request" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "workflow"."timer" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"record_type" text NOT NULL,
	"record_id" uuid NOT NULL,
	"key" text NOT NULL,
	"label" text NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"status" "workflow"."timer_status" DEFAULT 'open' NOT NULL,
	"satisfied_at" timestamp with time zone,
	"owner_user_id" uuid,
	"rule_ref" text
);
--> statement-breakpoint
ALTER TABLE "workflow"."timer" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "forms"."form_response" ADD CONSTRAINT "form_response_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "forms"."form_response_item" ADD CONSTRAINT "form_response_item_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "forms"."form_response_item" ADD CONSTRAINT "form_response_item_response_id_form_response_id_fk" FOREIGN KEY ("response_id") REFERENCES "forms"."form_response"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intake"."allegation" ADD CONSTRAINT "allegation_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intake"."allegation" ADD CONSTRAINT "allegation_report_id_report_id_fk" FOREIGN KEY ("report_id") REFERENCES "intake"."report"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intake"."allegation" ADD CONSTRAINT "allegation_victim_participant_id_report_participant_id_fk" FOREIGN KEY ("victim_participant_id") REFERENCES "intake"."report_participant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intake"."allegation" ADD CONSTRAINT "allegation_maltreator_participant_id_report_participant_id_fk" FOREIGN KEY ("maltreator_participant_id") REFERENCES "intake"."report_participant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intake"."report" ADD CONSTRAINT "report_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intake"."report_participant" ADD CONSTRAINT "report_participant_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intake"."report_participant" ADD CONSTRAINT "report_participant_report_id_report_id_fk" FOREIGN KEY ("report_id") REFERENCES "intake"."report"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intake"."report_participant" ADD CONSTRAINT "report_participant_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investigation"."allegation_finding" ADD CONSTRAINT "allegation_finding_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investigation"."allegation_finding" ADD CONSTRAINT "allegation_finding_investigation_id_investigation_id_fk" FOREIGN KEY ("investigation_id") REFERENCES "investigation"."investigation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investigation"."appeal" ADD CONSTRAINT "appeal_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investigation"."appeal" ADD CONSTRAINT "appeal_investigation_id_investigation_id_fk" FOREIGN KEY ("investigation_id") REFERENCES "investigation"."investigation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investigation"."assessment" ADD CONSTRAINT "assessment_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investigation"."assessment" ADD CONSTRAINT "assessment_investigation_id_investigation_id_fk" FOREIGN KEY ("investigation_id") REFERENCES "investigation"."investigation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investigation"."assessment" ADD CONSTRAINT "assessment_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investigation"."case_request" ADD CONSTRAINT "case_request_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investigation"."case_request" ADD CONSTRAINT "case_request_investigation_id_investigation_id_fk" FOREIGN KEY ("investigation_id") REFERENCES "investigation"."investigation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investigation"."contact" ADD CONSTRAINT "contact_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investigation"."contact" ADD CONSTRAINT "contact_investigation_id_investigation_id_fk" FOREIGN KEY ("investigation_id") REFERENCES "investigation"."investigation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investigation"."investigation" ADD CONSTRAINT "investigation_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investigation"."participant" ADD CONSTRAINT "participant_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investigation"."participant" ADD CONSTRAINT "participant_investigation_id_investigation_id_fk" FOREIGN KEY ("investigation_id") REFERENCES "investigation"."investigation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investigation"."participant" ADD CONSTRAINT "participant_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person"."person" ADD CONSTRAINT "person_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person"."relationship" ADD CONSTRAINT "relationship_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person"."relationship" ADD CONSTRAINT "relationship_person_a_id_person_id_fk" FOREIGN KEY ("person_a_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person"."relationship" ADD CONSTRAINT "relationship_person_b_id_person_id_fk" FOREIGN KEY ("person_b_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow"."approval_request" ADD CONSTRAINT "approval_request_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow"."timer" ADD CONSTRAINT "timer_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "form_response_subject_idx" ON "forms"."form_response" USING btree ("subject_type","subject_id");--> statement-breakpoint
CREATE INDEX "form_response_item_response_idx" ON "forms"."form_response_item" USING btree ("response_id");--> statement-breakpoint
CREATE UNIQUE INDEX "report_number_uq" ON "intake"."report" USING btree ("agency_id","report_number");--> statement-breakpoint
CREATE UNIQUE INDEX "allegation_finding_uq" ON "investigation"."allegation_finding" USING btree ("investigation_id","allegation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "investigation_case_number_uq" ON "investigation"."investigation" USING btree ("agency_id","case_number");--> statement-breakpoint
CREATE UNIQUE INDEX "person_number_uq" ON "person"."person" USING btree ("agency_id","person_number");--> statement-breakpoint
CREATE INDEX "approval_request_pending_idx" ON "workflow"."approval_request" USING btree ("status","submitted_at");--> statement-breakpoint
CREATE INDEX "approval_request_record_idx" ON "workflow"."approval_request" USING btree ("record_type","record_id");--> statement-breakpoint
CREATE INDEX "timer_open_idx" ON "workflow"."timer" USING btree ("status","due_at");--> statement-breakpoint
CREATE INDEX "timer_record_idx" ON "workflow"."timer" USING btree ("record_type","record_id");--> statement-breakpoint
CREATE POLICY "form_response_tenant_isolation" ON "forms"."form_response" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "form_response_item_tenant_isolation" ON "forms"."form_response_item" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "allegation_tenant_isolation" ON "intake"."allegation" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "report_tenant_isolation" ON "intake"."report" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "report_participant_tenant_isolation" ON "intake"."report_participant" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "allegation_finding_tenant_isolation" ON "investigation"."allegation_finding" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "appeal_tenant_isolation" ON "investigation"."appeal" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "assessment_tenant_isolation" ON "investigation"."assessment" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "case_request_tenant_isolation" ON "investigation"."case_request" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "contact_tenant_isolation" ON "investigation"."contact" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "investigation_tenant_isolation" ON "investigation"."investigation" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "participant_tenant_isolation" ON "investigation"."participant" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "person_tenant_isolation" ON "person"."person" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "relationship_tenant_isolation" ON "person"."relationship" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "approval_request_tenant_isolation" ON "workflow"."approval_request" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "timer_tenant_isolation" ON "workflow"."timer" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);