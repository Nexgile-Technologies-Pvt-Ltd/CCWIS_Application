CREATE TABLE "investigation"."allegation_appeal" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"investigation_id" uuid NOT NULL,
	"allegation_id" uuid NOT NULL,
	"investigation_finding" text NOT NULL,
	"appealed_finding" text,
	"modified_finding" text,
	"final_finding" text,
	"finalized_on" date,
	"finalize_comment" text,
	"finalize_status" text,
	"finalized_by" uuid,
	"original_maltreator_person_id" uuid,
	"unnamed_person_id" uuid,
	"maltreator_removed" boolean DEFAULT false NOT NULL,
	"expungement_action" text,
	"do_not_expunge" boolean DEFAULT false NOT NULL,
	"manual_expungement_complete" boolean DEFAULT false NOT NULL,
	"law_enforcement_result" text,
	"expungement_narrative" text
);
--> statement-breakpoint
ALTER TABLE "investigation"."allegation_appeal" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "investigation"."appeal_stage" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"investigation_id" uuid NOT NULL,
	"allegation_appeal_id" uuid NOT NULL,
	"stage" text NOT NULL,
	"form_response_id" uuid NOT NULL,
	"decision" text
);
--> statement-breakpoint
ALTER TABLE "investigation"."appeal_stage" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "investigation"."allegation_finding" ADD COLUMN "expungement_eligible_on" date;--> statement-breakpoint
ALTER TABLE "investigation"."allegation_finding" ADD COLUMN "expunged_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "investigation"."allegation_appeal" ADD CONSTRAINT "allegation_appeal_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investigation"."allegation_appeal" ADD CONSTRAINT "allegation_appeal_investigation_id_investigation_id_fk" FOREIGN KEY ("investigation_id") REFERENCES "investigation"."investigation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investigation"."allegation_appeal" ADD CONSTRAINT "allegation_appeal_original_maltreator_person_id_person_id_fk" FOREIGN KEY ("original_maltreator_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investigation"."allegation_appeal" ADD CONSTRAINT "allegation_appeal_unnamed_person_id_person_id_fk" FOREIGN KEY ("unnamed_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investigation"."appeal_stage" ADD CONSTRAINT "appeal_stage_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investigation"."appeal_stage" ADD CONSTRAINT "appeal_stage_investigation_id_investigation_id_fk" FOREIGN KEY ("investigation_id") REFERENCES "investigation"."investigation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investigation"."appeal_stage" ADD CONSTRAINT "appeal_stage_allegation_appeal_id_allegation_appeal_id_fk" FOREIGN KEY ("allegation_appeal_id") REFERENCES "investigation"."allegation_appeal"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "allegation_appeal_uq" ON "investigation"."allegation_appeal" USING btree ("agency_id","allegation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "appeal_stage_uq" ON "investigation"."appeal_stage" USING btree ("allegation_appeal_id","stage");--> statement-breakpoint
CREATE POLICY "allegation_appeal_tenant_isolation" ON "investigation"."allegation_appeal" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "appeal_stage_tenant_isolation" ON "investigation"."appeal_stage" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
-- Increment 172 (reviewed, hand-written below this line): grants, forced RLS and the row audit for
-- the appeal per allegation and its stages. ccwis_app reads and writes, never deletes (DM8). The two
-- new allegation_finding columns are covered by that table's existing policy and row audit.
GRANT SELECT, INSERT, UPDATE ON investigation.allegation_appeal TO ccwis_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON investigation.appeal_stage TO ccwis_app;--> statement-breakpoint
ALTER TABLE investigation.allegation_appeal FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE investigation.appeal_stage FORCE ROW LEVEL SECURITY;--> statement-breakpoint
SELECT audit.enable_row_audit('investigation.allegation_appeal');--> statement-breakpoint
SELECT audit.enable_row_audit('investigation.appeal_stage');