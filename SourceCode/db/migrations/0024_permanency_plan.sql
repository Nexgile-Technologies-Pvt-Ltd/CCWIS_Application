CREATE TABLE "casework"."permanency_plan" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"version_no" integer NOT NULL,
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"primary_goal" text NOT NULL,
	"concurrent_goal" text,
	"goal_set_on" date NOT NULL,
	"target_on" date,
	"justification" text,
	"submitted_by" uuid,
	"decided_by" uuid,
	"decision_note" text,
	"last_reviewed_on" date,
	"ended_on" date,
	"end_reason" text
);
--> statement-breakpoint
ALTER TABLE "casework"."permanency_plan" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "casework"."permanency_review" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"reviewed_on" date NOT NULL,
	"remains_appropriate" boolean NOT NULL,
	"progress" text NOT NULL,
	"barriers" text
);
--> statement-breakpoint
ALTER TABLE "casework"."permanency_review" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "casework"."permanency_plan" ADD CONSTRAINT "permanency_plan_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."permanency_plan" ADD CONSTRAINT "permanency_plan_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."permanency_plan" ADD CONSTRAINT "permanency_plan_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."permanency_review" ADD CONSTRAINT "permanency_review_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."permanency_review" ADD CONSTRAINT "permanency_review_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."permanency_review" ADD CONSTRAINT "permanency_review_plan_id_permanency_plan_id_fk" FOREIGN KEY ("plan_id") REFERENCES "casework"."permanency_plan"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "permanency_plan_child_version_uq" ON "casework"."permanency_plan" USING btree ("case_id","child_person_id","version_no");--> statement-breakpoint
CREATE POLICY "permanency_plan_tenant_isolation" ON "casework"."permanency_plan" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "permanency_review_tenant_isolation" ON "casework"."permanency_review" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);