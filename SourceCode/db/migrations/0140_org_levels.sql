CREATE TABLE "platform"."org_level" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"deleted_at" timestamp with time zone,
	"agency_id" uuid NOT NULL,
	"key" text NOT NULL,
	"label" text NOT NULL,
	"rank" integer NOT NULL,
	"is_anchor" boolean DEFAULT false NOT NULL,
	"owns_cases" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "platform"."org_level" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "platform"."org_unit" ALTER COLUMN "level" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "casework"."service_case" ADD COLUMN "org_unit_id" uuid;--> statement-breakpoint
ALTER TABLE "intake"."report" ADD COLUMN "org_unit_id" uuid;--> statement-breakpoint
ALTER TABLE "investigation"."investigation" ADD COLUMN "org_unit_id" uuid;--> statement-breakpoint
ALTER TABLE "platform"."org_level" ADD CONSTRAINT "org_level_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "org_level_agency_key_uq" ON "platform"."org_level" USING btree ("agency_id","key");--> statement-breakpoint
CREATE POLICY "org_level_tenant_isolation" ON "platform"."org_level" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
DROP TYPE "platform"."org_unit_level";