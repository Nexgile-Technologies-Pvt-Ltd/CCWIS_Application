CREATE TABLE "casework"."living_arrangement" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"episode_id" uuid NOT NULL,
	"type" text NOT NULL,
	"start_at" timestamp with time zone NOT NULL,
	"end_at" timestamp with time zone,
	"note" text,
	"reported_at" timestamp with time zone,
	"report_reference" text
);
--> statement-breakpoint
ALTER TABLE "casework"."living_arrangement" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "casework"."removal_episode" ADD COLUMN "no_unsafe_reason" text;--> statement-breakpoint
ALTER TABLE "casework"."living_arrangement" ADD CONSTRAINT "living_arrangement_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."living_arrangement" ADD CONSTRAINT "living_arrangement_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."living_arrangement" ADD CONSTRAINT "living_arrangement_episode_id_removal_episode_id_fk" FOREIGN KEY ("episode_id") REFERENCES "casework"."removal_episode"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "living_arrangement_tenant_isolation" ON "casework"."living_arrangement" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);