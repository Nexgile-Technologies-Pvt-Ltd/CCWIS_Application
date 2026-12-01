CREATE TABLE "casework"."plan_candidacy" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"track" text NOT NULL,
	"candidate" boolean NOT NULL,
	"determined_on" date NOT NULL,
	"criteria" text[] DEFAULT '{}' NOT NULL,
	"ebp_referral" boolean DEFAULT false NOT NULL,
	"ebp_utilization" text,
	"ebp_reason" text,
	"family_first_attested" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "casework"."plan_candidacy" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "casework"."plan_item" ADD COLUMN "code" text;--> statement-breakpoint
ALTER TABLE "casework"."plan_item" ADD COLUMN "status" text;--> statement-breakpoint
ALTER TABLE "casework"."plan_item" ADD COLUMN "related_needs" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "casework"."plan_item" ADD COLUMN "related_strengths" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "casework"."plan_item" ADD COLUMN "responsible_person_id" uuid;--> statement-breakpoint
ALTER TABLE "casework"."plan_item" ADD COLUMN "start_on" date;--> statement-breakpoint
ALTER TABLE "casework"."plan_item" ADD COLUMN "end_on" date;--> statement-breakpoint
ALTER TABLE "casework"."plan_item" ADD COLUMN "comments" text;--> statement-breakpoint
ALTER TABLE "casework"."service_plan" ADD COLUMN "name" text;--> statement-breakpoint
ALTER TABLE "casework"."service_plan" ADD COLUMN "start_on" date;--> statement-breakpoint
ALTER TABLE "casework"."service_plan" ADD COLUMN "end_on" date;--> statement-breakpoint
ALTER TABLE "casework"."plan_candidacy" ADD CONSTRAINT "plan_candidacy_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."plan_candidacy" ADD CONSTRAINT "plan_candidacy_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."plan_candidacy" ADD CONSTRAINT "plan_candidacy_plan_id_service_plan_id_fk" FOREIGN KEY ("plan_id") REFERENCES "casework"."service_plan"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."plan_candidacy" ADD CONSTRAINT "plan_candidacy_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "plan_candidacy_uq" ON "casework"."plan_candidacy" USING btree ("plan_id","child_person_id");--> statement-breakpoint
CREATE POLICY "plan_candidacy_tenant_isolation" ON "casework"."plan_candidacy" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);