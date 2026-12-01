CREATE SCHEMA "platform";
--> statement-breakpoint
CREATE TYPE "platform"."agency_type" AS ENUM('state', 'county', 'tribe');--> statement-breakpoint
CREATE TYPE "platform"."org_unit_level" AS ENUM('state', 'region', 'county', 'office', 'unit');--> statement-breakpoint
CREATE TABLE "platform"."agency" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"deleted_at" timestamp with time zone,
	"name" text NOT NULL,
	"type" "platform"."agency_type" NOT NULL,
	"time_zone" text NOT NULL,
	"state_fips" text
);
--> statement-breakpoint
ALTER TABLE "platform"."agency" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "platform"."org_unit" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"deleted_at" timestamp with time zone,
	"agency_id" uuid NOT NULL,
	"parent_id" uuid,
	"level" "platform"."org_unit_level" NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "platform"."org_unit" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "platform"."org_unit" ADD CONSTRAINT "org_unit_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform"."org_unit" ADD CONSTRAINT "org_unit_parent_id_org_unit_id_fk" FOREIGN KEY ("parent_id") REFERENCES "platform"."org_unit"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "agency_tenant_isolation" ON "platform"."agency" AS PERMISSIVE FOR ALL TO public USING (id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "org_unit_tenant_isolation" ON "platform"."org_unit" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);