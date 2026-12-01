CREATE SCHEMA "icpc";
--> statement-breakpoint
CREATE TABLE "icpc"."icpc_request" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"request_number" text NOT NULL,
	"receiving_state" text NOT NULL,
	"placement_type" text NOT NULL,
	"resource_name" text,
	"resource_address" text,
	"checklist" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"submitted_by" uuid,
	"submitted_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"send_count" integer DEFAULT 0 NOT NULL,
	"decision_on" date,
	"decision_note" text,
	"communications" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"closed_on" date,
	"close_reason" text,
	"reopen_count" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "icpc"."icpc_request" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "icpc"."icpc_request" ADD CONSTRAINT "icpc_request_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icpc"."icpc_request" ADD CONSTRAINT "icpc_request_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "icpc_request_tenant_isolation" ON "icpc"."icpc_request" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);