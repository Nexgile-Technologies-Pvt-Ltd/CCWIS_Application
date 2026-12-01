CREATE TABLE "casework"."credit_check" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"removal_id" uuid NOT NULL,
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"identity_method" text,
	"identity_note" text,
	"batch_id" uuid,
	"submitted_on" date,
	"results" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"reviewed_on" date,
	"review_note" text,
	"dispute_filed_on" date,
	"dispute_note" text
);
--> statement-breakpoint
ALTER TABLE "casework"."credit_check" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "casework"."credit_check" ADD CONSTRAINT "credit_check_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."credit_check" ADD CONSTRAINT "credit_check_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."credit_check" ADD CONSTRAINT "credit_check_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."credit_check" ADD CONSTRAINT "credit_check_removal_id_removal_episode_id_fk" FOREIGN KEY ("removal_id") REFERENCES "casework"."removal_episode"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "credit_check_tenant_isolation" ON "casework"."credit_check" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);