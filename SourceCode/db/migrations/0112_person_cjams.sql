CREATE TABLE "person"."program_assignment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"deleted_at" timestamp with time zone,
	"agency_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"record_type" text NOT NULL,
	"record_id" uuid NOT NULL,
	"program_area" text NOT NULL,
	"sub_program_area" text,
	"start_on" date NOT NULL,
	"end_on" date,
	"end_reason" text,
	"ifps_at_risk" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "person"."program_assignment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "person"."worker_safety" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"deleted_at" timestamp with time zone,
	"agency_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"from_on" date,
	"to_on" date,
	"note" text,
	"question" text NOT NULL,
	"answer" text NOT NULL,
	"reason" text
);
--> statement-breakpoint
ALTER TABLE "person"."worker_safety" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "name_prefix" text;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "name_suffix" text;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "death_date_estimated" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "secondary_language" text;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "marital_status" text;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "marital_comment" text;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "us_citizen" text;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "citizenship" text;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "nationality" text;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "religion" text;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "occupation" text;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "physical" jsonb;--> statement-breakpoint
ALTER TABLE "person"."relationship" ADD COLUMN "is_caregiver" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "person"."program_assignment" ADD CONSTRAINT "program_assignment_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person"."program_assignment" ADD CONSTRAINT "program_assignment_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person"."worker_safety" ADD CONSTRAINT "worker_safety_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person"."worker_safety" ADD CONSTRAINT "worker_safety_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "program_assignment_tenant_isolation" ON "person"."program_assignment" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "worker_safety_tenant_isolation" ON "person"."worker_safety" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);