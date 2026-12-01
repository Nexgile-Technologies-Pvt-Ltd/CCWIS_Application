CREATE SCHEMA "eligibility";
--> statement-breakpoint
CREATE TABLE "eligibility"."ive_determination" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"removal_episode_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"type" text NOT NULL,
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"specialist_id" uuid,
	"supervisor_id" uuid,
	"worksheet_response_id" uuid,
	"outcome" text,
	"components" jsonb,
	"rule_refs" text[],
	"determined_at" timestamp with time zone,
	"narrative" text,
	"submitted_by" uuid,
	"decided_by" uuid,
	"decision_note" text
);
--> statement-breakpoint
ALTER TABLE "eligibility"."ive_determination" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "eligibility"."ive_determination" ADD CONSTRAINT "ive_determination_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eligibility"."ive_determination" ADD CONSTRAINT "ive_determination_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eligibility"."ive_determination" ADD CONSTRAINT "ive_determination_removal_episode_id_removal_episode_id_fk" FOREIGN KEY ("removal_episode_id") REFERENCES "casework"."removal_episode"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eligibility"."ive_determination" ADD CONSTRAINT "ive_determination_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ive_determination_removal_type_uq" ON "eligibility"."ive_determination" USING btree ("removal_episode_id","type");--> statement-breakpoint
CREATE POLICY "ive_determination_tenant_isolation" ON "eligibility"."ive_determination" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);