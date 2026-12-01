CREATE TABLE "investigation"."allegation_detail" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"investigation_id" uuid NOT NULL,
	"allegation_id" uuid NOT NULL,
	"not_applicable" boolean DEFAULT false NOT NULL,
	"location" text,
	"other_jurisdiction" boolean DEFAULT false NOT NULL,
	"incident_start" date,
	"incident_end" date,
	"incident_time" text,
	"approximate" boolean DEFAULT false NOT NULL,
	"injury_areas" text,
	"maltreatment_characteristics" text,
	"injury_characteristics" text,
	"characteristics_comment" text,
	"provider_involved" boolean DEFAULT false NOT NULL,
	"fatality_contributing" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "investigation"."allegation_detail" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "investigation"."contact" ADD COLUMN "purposes" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "investigation"."contact" ADD COLUMN "location_code" text;--> statement-breakpoint
ALTER TABLE "investigation"."contact" ADD COLUMN "ended_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "investigation"."contact" ADD COLUMN "direction" text;--> statement-breakpoint
ALTER TABLE "investigation"."contact" ADD COLUMN "completed" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "investigation"."contact" ADD COLUMN "subject_person_ids" uuid[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "investigation"."allegation_detail" ADD CONSTRAINT "allegation_detail_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investigation"."allegation_detail" ADD CONSTRAINT "allegation_detail_investigation_id_investigation_id_fk" FOREIGN KEY ("investigation_id") REFERENCES "investigation"."investigation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "allegation_detail_uq" ON "investigation"."allegation_detail" USING btree ("agency_id","allegation_id");--> statement-breakpoint
CREATE POLICY "allegation_detail_tenant_isolation" ON "investigation"."allegation_detail" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);