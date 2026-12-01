CREATE TABLE "person"."contact_method" (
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
	"type" text NOT NULL,
	"value" text NOT NULL,
	"preferred" boolean DEFAULT false NOT NULL,
	"safe_to_contact" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
ALTER TABLE "person"."contact_method" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "person"."education_record" (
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
	"school" text NOT NULL,
	"grade" text,
	"iep" boolean DEFAULT false NOT NULL,
	"plan_504" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "person"."education_record" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "person"."health_record" (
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
	"type" text NOT NULL,
	"description" text NOT NULL,
	"psychotropic" boolean DEFAULT false NOT NULL,
	"provider" text
);
--> statement-breakpoint
ALTER TABLE "person"."health_record" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "person"."income_record" (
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
	"source" text NOT NULL,
	"employer" text,
	"amount_cents" integer NOT NULL,
	"frequency" text NOT NULL,
	"verified_on" date
);
--> statement-breakpoint
ALTER TABLE "person"."income_record" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "person"."person_address" (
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
	"type" text NOT NULL,
	"line1" text NOT NULL,
	"line2" text,
	"city" text NOT NULL,
	"state" text,
	"postal_code" text,
	"county" text,
	"confidential" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "person"."person_address" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "person"."person_identifier" (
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
	"type" text NOT NULL,
	"value" text NOT NULL,
	"verified_on" date
);
--> statement-breakpoint
ALTER TABLE "person"."person_identifier" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "person"."person_name" (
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
	"type" text NOT NULL,
	"given_name" text NOT NULL,
	"family_name" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "person"."person_name" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "primary_language" text;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "interpreter_needed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "races" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "ethnicity" text;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "tribal_affiliation" text;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "death_date" date;--> statement-breakpoint
ALTER TABLE "person"."contact_method" ADD CONSTRAINT "contact_method_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person"."contact_method" ADD CONSTRAINT "contact_method_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD CONSTRAINT "education_record_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD CONSTRAINT "education_record_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person"."health_record" ADD CONSTRAINT "health_record_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person"."health_record" ADD CONSTRAINT "health_record_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person"."income_record" ADD CONSTRAINT "income_record_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person"."income_record" ADD CONSTRAINT "income_record_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person"."person_address" ADD CONSTRAINT "person_address_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person"."person_address" ADD CONSTRAINT "person_address_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person"."person_identifier" ADD CONSTRAINT "person_identifier_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person"."person_identifier" ADD CONSTRAINT "person_identifier_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person"."person_name" ADD CONSTRAINT "person_name_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person"."person_name" ADD CONSTRAINT "person_name_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "contact_method_tenant_isolation" ON "person"."contact_method" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "education_record_tenant_isolation" ON "person"."education_record" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "health_record_tenant_isolation" ON "person"."health_record" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "income_record_tenant_isolation" ON "person"."income_record" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "person_address_tenant_isolation" ON "person"."person_address" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "person_identifier_tenant_isolation" ON "person"."person_identifier" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "person_name_tenant_isolation" ON "person"."person_name" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);