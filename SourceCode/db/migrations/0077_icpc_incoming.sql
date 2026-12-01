CREATE TABLE "icpc"."icpc_incoming" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"request_number" text NOT NULL,
	"sending_state" text NOT NULL,
	"sending_reference" text,
	"received_on" date NOT NULL,
	"child_given_name" text NOT NULL,
	"child_family_name" text NOT NULL,
	"child_birth_date" date,
	"placement_type" text NOT NULL,
	"resource_name" text NOT NULL,
	"resource_address" text,
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"assigned_to" uuid,
	"home_study_on" date,
	"recommendation" text,
	"recommendation_note" text,
	"decision_on" date,
	"decision_note" text,
	"supervision_reports" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"closed_on" date,
	"close_reason" text
);
--> statement-breakpoint
ALTER TABLE "icpc"."icpc_incoming" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "icpc"."icpc_incoming" ADD CONSTRAINT "icpc_incoming_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "icpc_incoming_tenant_isolation" ON "icpc"."icpc_incoming" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);