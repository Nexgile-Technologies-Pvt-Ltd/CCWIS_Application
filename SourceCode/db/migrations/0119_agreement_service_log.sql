CREATE TABLE "casework"."service_agreement" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"agreement_on" date NOT NULL,
	"signature_obtained" boolean DEFAULT false NOT NULL,
	"signed_on" date,
	"family_member_ids" uuid[] DEFAULT '{}' NOT NULL,
	"collateral" text,
	"reason" text NOT NULL,
	"status" text NOT NULL,
	"submitted_by" uuid,
	"submitted_at" timestamp with time zone,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"decision_note" text
);
--> statement-breakpoint
ALTER TABLE "casework"."service_agreement" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "casework"."service_log" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"deleted_at" timestamp with time zone,
	"service" text NOT NULL,
	"provider" text,
	"person_ids" uuid[] DEFAULT '{}' NOT NULL,
	"planned_start" date NOT NULL,
	"planned_end" date,
	"actual_start" date,
	"actual_end" date,
	"notes" text
);
--> statement-breakpoint
ALTER TABLE "casework"."service_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "casework"."case_member" ADD COLUMN "confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "casework"."case_member" ADD COLUMN "confirmed_by" uuid;--> statement-breakpoint
ALTER TABLE "casework"."service_case" ADD COLUMN "closure_decision" text;--> statement-breakpoint
ALTER TABLE "casework"."service_agreement" ADD CONSTRAINT "service_agreement_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."service_agreement" ADD CONSTRAINT "service_agreement_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."service_log" ADD CONSTRAINT "service_log_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."service_log" ADD CONSTRAINT "service_log_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "service_agreement_tenant_isolation" ON "casework"."service_agreement" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "service_log_tenant_isolation" ON "casework"."service_log" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);