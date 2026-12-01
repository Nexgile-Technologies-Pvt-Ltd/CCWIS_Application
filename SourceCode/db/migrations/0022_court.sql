CREATE SCHEMA "court";
--> statement-breakpoint
CREATE TABLE "court"."court_order" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"hearing_id" uuid NOT NULL,
	"ordered_on" date NOT NULL,
	"type" text NOT NULL,
	"contrary_to_welfare" boolean,
	"reasonable_efforts_prevent" boolean,
	"reasonable_efforts_permanency" boolean,
	"best_interest" boolean,
	"permanency_goal" text,
	"qrtp_decision" text,
	"no_efforts_acknowledged" boolean DEFAULT false NOT NULL,
	"note" text
);
--> statement-breakpoint
ALTER TABLE "court"."court_order" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "court"."hearing" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"legal_action_id" uuid NOT NULL,
	"type" text NOT NULL,
	"scheduled_at" timestamp with time zone NOT NULL,
	"status" text NOT NULL,
	"held_at" timestamp with time zone,
	"judge" text,
	"continuance_reason" text,
	"note" text
);
--> statement-breakpoint
ALTER TABLE "court"."hearing" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "court"."legal_action" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"type" text NOT NULL,
	"filed_on" date NOT NULL,
	"court" text NOT NULL,
	"docket_number" text,
	"status" text NOT NULL,
	"note" text
);
--> statement-breakpoint
ALTER TABLE "court"."legal_action" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "court"."legal_custody" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"custodian" text NOT NULL,
	"custodian_name" text,
	"from_on" date NOT NULL,
	"to_on" date,
	"order_id" uuid
);
--> statement-breakpoint
ALTER TABLE "court"."legal_custody" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "court"."parental_rights" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"parent_person_id" uuid NOT NULL,
	"status" text NOT NULL,
	"effective_on" date NOT NULL,
	"appealed" boolean DEFAULT false NOT NULL,
	"order_id" uuid
);
--> statement-breakpoint
ALTER TABLE "court"."parental_rights" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "court"."court_order" ADD CONSTRAINT "court_order_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "court"."court_order" ADD CONSTRAINT "court_order_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "court"."court_order" ADD CONSTRAINT "court_order_hearing_id_hearing_id_fk" FOREIGN KEY ("hearing_id") REFERENCES "court"."hearing"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "court"."hearing" ADD CONSTRAINT "hearing_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "court"."hearing" ADD CONSTRAINT "hearing_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "court"."hearing" ADD CONSTRAINT "hearing_legal_action_id_legal_action_id_fk" FOREIGN KEY ("legal_action_id") REFERENCES "court"."legal_action"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "court"."legal_action" ADD CONSTRAINT "legal_action_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "court"."legal_action" ADD CONSTRAINT "legal_action_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "court"."legal_action" ADD CONSTRAINT "legal_action_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "court"."legal_custody" ADD CONSTRAINT "legal_custody_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "court"."legal_custody" ADD CONSTRAINT "legal_custody_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "court"."legal_custody" ADD CONSTRAINT "legal_custody_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "court"."legal_custody" ADD CONSTRAINT "legal_custody_order_id_court_order_id_fk" FOREIGN KEY ("order_id") REFERENCES "court"."court_order"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "court"."parental_rights" ADD CONSTRAINT "parental_rights_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "court"."parental_rights" ADD CONSTRAINT "parental_rights_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "court"."parental_rights" ADD CONSTRAINT "parental_rights_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "court"."parental_rights" ADD CONSTRAINT "parental_rights_parent_person_id_person_id_fk" FOREIGN KEY ("parent_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "court"."parental_rights" ADD CONSTRAINT "parental_rights_order_id_court_order_id_fk" FOREIGN KEY ("order_id") REFERENCES "court"."court_order"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "court_order_hearing_uq" ON "court"."court_order" USING btree ("hearing_id");--> statement-breakpoint
CREATE UNIQUE INDEX "parental_rights_uq" ON "court"."parental_rights" USING btree ("child_person_id","parent_person_id");--> statement-breakpoint
CREATE POLICY "court_order_tenant_isolation" ON "court"."court_order" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "hearing_tenant_isolation" ON "court"."hearing" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "legal_action_tenant_isolation" ON "court"."legal_action" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "legal_custody_tenant_isolation" ON "court"."legal_custody" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "parental_rights_tenant_isolation" ON "court"."parental_rights" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);