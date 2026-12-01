CREATE TABLE "finance"."vendor" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"legal_name" text NOT NULL,
	"normalized_name" text NOT NULL,
	"tin_encrypted" text NOT NULL,
	"tin_hash" text NOT NULL,
	"tin_last4" text NOT NULL,
	"tin_type" text NOT NULL,
	"address" text NOT NULL,
	"remittance" text,
	"vendor_number" text,
	"provider_ref_id" uuid,
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"inactive_reason" text
);
--> statement-breakpoint
ALTER TABLE "finance"."vendor" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "finance"."vendor" ADD CONSTRAINT "vendor_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."vendor" ADD CONSTRAINT "vendor_provider_ref_id_provider_ref_id_fk" FOREIGN KEY ("provider_ref_id") REFERENCES "provider"."provider_ref"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "vendor_tin_uq" ON "finance"."vendor" USING btree ("agency_id","tin_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "vendor_number_uq" ON "finance"."vendor" USING btree ("agency_id","vendor_number");--> statement-breakpoint
CREATE POLICY "vendor_tenant_isolation" ON "finance"."vendor" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);