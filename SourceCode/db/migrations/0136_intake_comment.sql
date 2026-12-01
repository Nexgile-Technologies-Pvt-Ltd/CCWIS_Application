CREATE TABLE "intake"."intake_comment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"deleted_at" timestamp with time zone,
	"agency_id" uuid NOT NULL,
	"report_id" uuid NOT NULL,
	"body" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "intake"."intake_comment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "intake"."intake_comment" ADD CONSTRAINT "intake_comment_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intake"."intake_comment" ADD CONSTRAINT "intake_comment_report_id_report_id_fk" FOREIGN KEY ("report_id") REFERENCES "intake"."report"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "intake_comment_tenant_isolation" ON "intake"."intake_comment" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);