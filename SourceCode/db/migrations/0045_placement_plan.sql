CREATE TABLE "casework"."placement_plan" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"episode_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"version_no" integer NOT NULL,
	"status" text NOT NULL,
	"response_id" uuid,
	"completed_on" date,
	"court_approved_on" date
);
--> statement-breakpoint
ALTER TABLE "casework"."placement_plan" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "casework"."placement_plan_signature" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"role" text NOT NULL,
	"name" text NOT NULL,
	"signed_on" date,
	"not_signed_reason" text
);
--> statement-breakpoint
ALTER TABLE "casework"."placement_plan_signature" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "casework"."placement_plan" ADD CONSTRAINT "placement_plan_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."placement_plan" ADD CONSTRAINT "placement_plan_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."placement_plan" ADD CONSTRAINT "placement_plan_episode_id_removal_episode_id_fk" FOREIGN KEY ("episode_id") REFERENCES "casework"."removal_episode"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."placement_plan" ADD CONSTRAINT "placement_plan_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."placement_plan_signature" ADD CONSTRAINT "placement_plan_signature_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."placement_plan_signature" ADD CONSTRAINT "placement_plan_signature_plan_id_placement_plan_id_fk" FOREIGN KEY ("plan_id") REFERENCES "casework"."placement_plan"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "placement_plan_version_uq" ON "casework"."placement_plan" USING btree ("episode_id","version_no");--> statement-breakpoint
CREATE POLICY "placement_plan_tenant_isolation" ON "casework"."placement_plan" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "placement_plan_signature_tenant_isolation" ON "casework"."placement_plan_signature" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);