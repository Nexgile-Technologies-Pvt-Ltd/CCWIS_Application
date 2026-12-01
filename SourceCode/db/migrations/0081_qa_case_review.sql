CREATE TABLE "reporting"."qa_cycle" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"name" text NOT NULL,
	"criteria" jsonb NOT NULL,
	"sample_size" integer NOT NULL,
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"seed" integer,
	"pool_size" integer,
	"sampled_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"close_note" text
);
--> statement-breakpoint
ALTER TABLE "reporting"."qa_cycle" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "reporting"."qa_review" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"cycle_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"case_number" text NOT NULL,
	"status" text NOT NULL,
	"reviewer_id" uuid,
	"response_id" uuid,
	"outcome" text,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "reporting"."qa_review" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "reporting"."qa_cycle" ADD CONSTRAINT "qa_cycle_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reporting"."qa_review" ADD CONSTRAINT "qa_review_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reporting"."qa_review" ADD CONSTRAINT "qa_review_cycle_id_qa_cycle_id_fk" FOREIGN KEY ("cycle_id") REFERENCES "reporting"."qa_cycle"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "qa_review_cycle_case_uq" ON "reporting"."qa_review" USING btree ("cycle_id","case_id");--> statement-breakpoint
CREATE POLICY "qa_cycle_tenant_isolation" ON "reporting"."qa_cycle" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "qa_review_tenant_isolation" ON "reporting"."qa_review" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);