CREATE TABLE "provider"."provider_member" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"provider_ref_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"caregiver_position" integer,
	"given_name" text NOT NULL,
	"family_name" text NOT NULL,
	"birth_date" date,
	"sex" text,
	"races" text[] DEFAULT '{}' NOT NULL,
	"ethnicity" text,
	"tribal_membership" text,
	"from_on" date NOT NULL,
	"to_on" date
);
--> statement-breakpoint
ALTER TABLE "provider"."provider_member" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "provider"."provider_ref" ADD COLUMN "household_marital_status" text;--> statement-breakpoint
ALTER TABLE "provider"."provider_member" ADD CONSTRAINT "provider_member_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider"."provider_member" ADD CONSTRAINT "provider_member_provider_ref_id_provider_ref_id_fk" FOREIGN KEY ("provider_ref_id") REFERENCES "provider"."provider_ref"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "provider_member_external_uq" ON "provider"."provider_member" USING btree ("agency_id","provider_ref_id","external_id");--> statement-breakpoint
CREATE POLICY "provider_member_tenant_isolation" ON "provider"."provider_member" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);