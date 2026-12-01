CREATE TABLE "casework"."plan_signature" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"deleted_at" timestamp with time zone,
	"plan_id" uuid NOT NULL,
	"signer_type" text NOT NULL,
	"person_id" uuid,
	"name" text NOT NULL,
	"signed_on" date NOT NULL,
	"method" text NOT NULL,
	"drawn_image" text,
	"uploaded_reference" text,
	"comments" text
);
--> statement-breakpoint
ALTER TABLE "casework"."plan_signature" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "casework"."visitation_plan" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"deleted_at" timestamp with time zone,
	"child_person_id" uuid NOT NULL,
	"visitor" text NOT NULL,
	"frequency" text NOT NULL,
	"location" text,
	"supervised" boolean DEFAULT false NOT NULL,
	"established_on" date NOT NULL,
	"end_on" date,
	"details" text
);
--> statement-breakpoint
ALTER TABLE "casework"."visitation_plan" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "casework"."plan_signature" ADD CONSTRAINT "plan_signature_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."plan_signature" ADD CONSTRAINT "plan_signature_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."plan_signature" ADD CONSTRAINT "plan_signature_plan_id_service_plan_id_fk" FOREIGN KEY ("plan_id") REFERENCES "casework"."service_plan"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."plan_signature" ADD CONSTRAINT "plan_signature_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."visitation_plan" ADD CONSTRAINT "visitation_plan_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."visitation_plan" ADD CONSTRAINT "visitation_plan_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."visitation_plan" ADD CONSTRAINT "visitation_plan_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "plan_signature_tenant_isolation" ON "casework"."plan_signature" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "visitation_plan_tenant_isolation" ON "casework"."visitation_plan" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);