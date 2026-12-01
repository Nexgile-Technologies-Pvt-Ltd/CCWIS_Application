CREATE SCHEMA "provider";
--> statement-breakpoint
CREATE TABLE "casework"."placement" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"episode_id" uuid NOT NULL,
	"provider_ref_id" uuid NOT NULL,
	"setting" text NOT NULL,
	"start_at" timestamp with time zone NOT NULL,
	"end_at" timestamp with time zone,
	"end_reason" text,
	"justification" text,
	"status" text NOT NULL,
	"submitted_by" uuid,
	"decided_by" uuid,
	"decision_note" text
);
--> statement-breakpoint
ALTER TABLE "casework"."placement" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "casework"."removal_episode" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"episode_no" integer NOT NULL,
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"removed_at" timestamp with time zone NOT NULL,
	"manner" text NOT NULL,
	"reasons" text[] NOT NULL,
	"caretaker_structure" text NOT NULL,
	"legal_custody" text NOT NULL,
	"circumstances" text NOT NULL,
	"shelter_hearing_on" date,
	"contrary_to_welfare" boolean,
	"removal_necessary" boolean,
	"reasonable_efforts" boolean,
	"submitted_by" uuid,
	"decided_by" uuid,
	"decision_note" text,
	"exit_at" timestamp with time zone,
	"exit_reason" text,
	"exit_note" text
);
--> statement-breakpoint
ALTER TABLE "casework"."removal_episode" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "provider"."provider_ref" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"deleted_at" timestamp with time zone,
	"agency_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"licence_status" text NOT NULL,
	"capacity" integer DEFAULT 0 NOT NULL,
	"county" text
);
--> statement-breakpoint
ALTER TABLE "provider"."provider_ref" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "casework"."placement" ADD CONSTRAINT "placement_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."placement" ADD CONSTRAINT "placement_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."placement" ADD CONSTRAINT "placement_episode_id_removal_episode_id_fk" FOREIGN KEY ("episode_id") REFERENCES "casework"."removal_episode"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."removal_episode" ADD CONSTRAINT "removal_episode_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."removal_episode" ADD CONSTRAINT "removal_episode_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."removal_episode" ADD CONSTRAINT "removal_episode_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider"."provider_ref" ADD CONSTRAINT "provider_ref_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "removal_episode_child_no_uq" ON "casework"."removal_episode" USING btree ("case_id","child_person_id","episode_no");--> statement-breakpoint
CREATE UNIQUE INDEX "provider_ref_external_uq" ON "provider"."provider_ref" USING btree ("agency_id","external_id");--> statement-breakpoint
CREATE POLICY "placement_tenant_isolation" ON "casework"."placement" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "removal_episode_tenant_isolation" ON "casework"."removal_episode" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "provider_ref_tenant_isolation" ON "provider"."provider_ref" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);