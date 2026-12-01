CREATE TABLE "intake"."intake_contact" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"deleted_at" timestamp with time zone,
	"agency_id" uuid NOT NULL,
	"report_id" uuid NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"type" text NOT NULL,
	"method" text NOT NULL,
	"contact_name" text NOT NULL,
	"participant_ids" uuid[] DEFAULT '{}' NOT NULL,
	"summary" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "intake"."intake_contact" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "intake"."quick_person" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"deleted_at" timestamp with time zone,
	"agency_id" uuid NOT NULL,
	"report_id" uuid NOT NULL,
	"given_name" text NOT NULL,
	"family_name" text NOT NULL,
	"birth_date" date,
	"age" integer,
	"sex" text,
	"roles" text[] NOT NULL,
	"resolved_person_id" uuid
);
--> statement-breakpoint
ALTER TABLE "intake"."quick_person" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "intake"."intake_contact" ADD CONSTRAINT "intake_contact_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intake"."intake_contact" ADD CONSTRAINT "intake_contact_report_id_report_id_fk" FOREIGN KEY ("report_id") REFERENCES "intake"."report"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intake"."quick_person" ADD CONSTRAINT "quick_person_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intake"."quick_person" ADD CONSTRAINT "quick_person_report_id_report_id_fk" FOREIGN KEY ("report_id") REFERENCES "intake"."report"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intake"."quick_person" ADD CONSTRAINT "quick_person_resolved_person_id_person_id_fk" FOREIGN KEY ("resolved_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "intake_contact_tenant_isolation" ON "intake"."intake_contact" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "quick_person_tenant_isolation" ON "intake"."quick_person" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);