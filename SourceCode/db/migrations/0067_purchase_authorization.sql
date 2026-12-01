CREATE TABLE "finance"."purchase_authorization" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"child_person_id" uuid,
	"plan_item_id" uuid,
	"vendor" text NOT NULL,
	"service" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"needed_on" date,
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"levels" text[] NOT NULL,
	"approved_levels" integer DEFAULT 0 NOT NULL,
	"approvals" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"authorization_number" text,
	"submitted_by" uuid,
	"decision_note" text
);
--> statement-breakpoint
ALTER TABLE "finance"."purchase_authorization" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "finance"."purchase_authorization" ADD CONSTRAINT "purchase_authorization_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."purchase_authorization" ADD CONSTRAINT "purchase_authorization_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "purchase_authorization_tenant_isolation" ON "finance"."purchase_authorization" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);