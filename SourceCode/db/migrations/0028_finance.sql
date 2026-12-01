CREATE SCHEMA "finance";
--> statement-breakpoint
CREATE TABLE "finance"."payment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"validation_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"provider_ref_id" uuid NOT NULL,
	"service_from" date NOT NULL,
	"service_to" date NOT NULL,
	"days" integer NOT NULL,
	"daily_rate_cents" integer NOT NULL,
	"amount_cents" integer NOT NULL,
	"funding_source" text NOT NULL,
	"rate_ref" text NOT NULL,
	"status" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "finance"."payment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "finance"."payment_run" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"period_month" date NOT NULL,
	"type" text NOT NULL,
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"payment_count" integer DEFAULT 0 NOT NULL,
	"total_cents" integer DEFAULT 0 NOT NULL,
	"ive_cents" integer DEFAULT 0 NOT NULL,
	"submitted_by" uuid,
	"decided_by" uuid,
	"decision_note" text
);
--> statement-breakpoint
ALTER TABLE "finance"."payment_run" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "finance"."placement_validation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"placement_id" uuid NOT NULL,
	"removal_episode_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"provider_ref_id" uuid NOT NULL,
	"period_month" date NOT NULL,
	"service_from" date NOT NULL,
	"service_to" date NOT NULL,
	"days" integer NOT NULL,
	"status" text NOT NULL,
	"exceptions" jsonb,
	"validated_by" uuid,
	"validated_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "finance"."placement_validation" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "finance"."payment" ADD CONSTRAINT "payment_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."payment" ADD CONSTRAINT "payment_run_id_payment_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "finance"."payment_run"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."payment" ADD CONSTRAINT "payment_validation_id_placement_validation_id_fk" FOREIGN KEY ("validation_id") REFERENCES "finance"."placement_validation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."payment_run" ADD CONSTRAINT "payment_run_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."placement_validation" ADD CONSTRAINT "placement_validation_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."placement_validation" ADD CONSTRAINT "placement_validation_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."placement_validation" ADD CONSTRAINT "placement_validation_placement_id_placement_id_fk" FOREIGN KEY ("placement_id") REFERENCES "casework"."placement"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."placement_validation" ADD CONSTRAINT "placement_validation_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."placement_validation" ADD CONSTRAINT "placement_validation_provider_ref_id_provider_ref_id_fk" FOREIGN KEY ("provider_ref_id") REFERENCES "provider"."provider_ref"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "payment_validation_run_uq" ON "finance"."payment" USING btree ("run_id","validation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "placement_validation_month_uq" ON "finance"."placement_validation" USING btree ("placement_id","period_month");--> statement-breakpoint
CREATE POLICY "payment_tenant_isolation" ON "finance"."payment" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "payment_run_tenant_isolation" ON "finance"."payment_run" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "placement_validation_tenant_isolation" ON "finance"."placement_validation" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);