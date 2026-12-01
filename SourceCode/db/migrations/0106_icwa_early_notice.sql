CREATE TABLE "icwa"."early_notice" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"tribe" text NOT NULL,
	"event" text NOT NULL,
	"event_at" timestamp with time zone NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"phone_at" timestamp with time zone,
	"phone_contact" text,
	"written_at" timestamp with time zone,
	"written_method" text,
	"status" text NOT NULL,
	"late" boolean,
	"note" text
);
--> statement-breakpoint
ALTER TABLE "icwa"."early_notice" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "icwa"."early_notice" ADD CONSTRAINT "early_notice_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."early_notice" ADD CONSTRAINT "early_notice_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icwa"."early_notice" ADD CONSTRAINT "early_notice_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "early_notice_tenant_isolation" ON "icwa"."early_notice" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);