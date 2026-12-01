CREATE SCHEMA "icwa";
--> statement-breakpoint
CREATE TABLE "icwa"."determination" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"version_no" integer NOT NULL,
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"applies" boolean NOT NULL,
	"tribe" text,
	"basis" text NOT NULL,
	"determined_on" date NOT NULL,
	"retroactive_review" boolean DEFAULT false NOT NULL,
	"submitted_by" uuid,
	"decided_by" uuid,
	"decision_note" text
);
--> statement-breakpoint
ALTER TABLE "icwa"."determination" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "icwa"."inquiry" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"deleted_at" timestamp with time zone,
	"case_id" uuid,
	"asked_on" date NOT NULL,
	"respondent" text NOT NULL,
	"respondent_name" text,
	"response" text NOT NULL,
	"tribes_named" text[] DEFAULT '{}' NOT NULL,
	"note" text
);
--> statement-breakpoint
ALTER TABLE "icwa"."inquiry" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "icwa"."notice" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"hearing_id" uuid,
	"hearing_on" date NOT NULL,
	"status" text NOT NULL,
	"sent_on" date,
	"method" text,
	"note" text
);
--> statement-breakpoint
ALTER TABLE "icwa"."notice" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "icwa"."notice_recipient" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"notice_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"received_on" date,
	"response" text,
	"responded_on" date
);
--> statement-breakpoint
ALTER TABLE "icwa"."notice_recipient" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "icwa"."tribal_affiliation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"tribe" text NOT NULL,
	"status" text NOT NULL,
	"source" text NOT NULL,
	"effective_on" date NOT NULL,
	"ended_on" date,
	"reason" text
);
--> statement-breakpoint
ALTER TABLE "icwa"."tribal_affiliation" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "icwa"."determination" ADD CONSTRAINT "determination_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."determination" ADD CONSTRAINT "determination_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."inquiry" ADD CONSTRAINT "inquiry_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."inquiry" ADD CONSTRAINT "inquiry_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."inquiry" ADD CONSTRAINT "inquiry_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."notice" ADD CONSTRAINT "notice_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."notice" ADD CONSTRAINT "notice_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."notice" ADD CONSTRAINT "notice_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."notice_recipient" ADD CONSTRAINT "notice_recipient_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."notice_recipient" ADD CONSTRAINT "notice_recipient_notice_id_notice_id_fk" FOREIGN KEY ("notice_id") REFERENCES "icwa"."notice"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."tribal_affiliation" ADD CONSTRAINT "tribal_affiliation_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."tribal_affiliation" ADD CONSTRAINT "tribal_affiliation_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "determination_tenant_isolation" ON "icwa"."determination" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "inquiry_tenant_isolation" ON "icwa"."inquiry" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "notice_tenant_isolation" ON "icwa"."notice" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "notice_recipient_tenant_isolation" ON "icwa"."notice_recipient" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tribal_affiliation_tenant_isolation" ON "icwa"."tribal_affiliation" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);