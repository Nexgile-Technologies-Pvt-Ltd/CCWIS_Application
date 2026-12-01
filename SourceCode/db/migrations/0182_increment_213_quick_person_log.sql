CREATE TABLE "person"."quick_person_log" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"deleted_at" timestamp with time zone,
	"agency_id" uuid NOT NULL,
	"record_type" text NOT NULL,
	"record_id" uuid NOT NULL,
	"card_id" uuid,
	"given_name" text NOT NULL,
	"family_name" text NOT NULL,
	"person_id" uuid,
	"activity" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "person"."quick_person_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "person"."quick_person_log" ADD CONSTRAINT "quick_person_log_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person"."quick_person_log" ADD CONSTRAINT "quick_person_log_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "quick_person_log_record_idx" ON "person"."quick_person_log" USING btree ("record_type","record_id");--> statement-breakpoint
CREATE POLICY "quick_person_log_tenant_isolation" ON "person"."quick_person_log" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
-- Increment 213 (reviewed, hand-written below this line): grants, forced RLS and the row audit for
-- the quick person history (C-1.2). ccwis_app reads and adds entries (the API never changes one) and
-- never deletes. The number is 0182 because 0181 is reserved for increment 201, built in parallel.
GRANT SELECT, INSERT ON person.quick_person_log TO ccwis_app;--> statement-breakpoint
ALTER TABLE person.quick_person_log FORCE ROW LEVEL SECURITY;--> statement-breakpoint
SELECT audit.enable_row_audit('person.quick_person_log');