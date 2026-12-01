CREATE TABLE "workflow"."case_assignment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"record_type" text NOT NULL,
	"record_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"responsibility" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"end_reason" text
);
--> statement-breakpoint
ALTER TABLE "workflow"."case_assignment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workflow"."case_assignment" ADD CONSTRAINT "case_assignment_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "case_assignment_record_idx" ON "workflow"."case_assignment" USING btree ("record_type","record_id");--> statement-breakpoint
CREATE POLICY "case_assignment_tenant_isolation" ON "workflow"."case_assignment" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);