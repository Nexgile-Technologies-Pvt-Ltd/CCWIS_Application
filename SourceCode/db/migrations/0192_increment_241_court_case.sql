CREATE TABLE "court"."court_case" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"client_person_id" uuid NOT NULL,
	"court_case_number" text NOT NULL,
	"start_on" date NOT NULL,
	"end_on" date
);
--> statement-breakpoint
ALTER TABLE "court"."court_case" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "court"."hearing" ADD COLUMN "court_case_id" uuid;--> statement-breakpoint
ALTER TABLE "court"."court_case" ADD CONSTRAINT "court_case_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "court"."court_case" ADD CONSTRAINT "court_case_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "court"."court_case" ADD CONSTRAINT "court_case_client_person_id_person_id_fk" FOREIGN KEY ("client_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "court_case_case_idx" ON "court"."court_case" USING btree ("case_id");--> statement-breakpoint
ALTER TABLE "court"."hearing" ADD CONSTRAINT "hearing_court_case_id_court_case_id_fk" FOREIGN KEY ("court_case_id") REFERENCES "court"."court_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "court_case_tenant_isolation" ON "court"."court_case" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
-- Increment 241 (reviewed, hand-written below this line; out-of-home gap brief part A, OOH-12;
-- spec part B §B2 "Court case numbers dialog"). Needs a second human review (engineering-standard
-- §10.1: migrations and RLS policies).
--
-- court.court_case: the court case number a court gave a client on the service case, recorded once
-- through its own dialog (before 241 it was typed per hearing into hearing.details). It has
-- agency_id, the DM2 columns, the tenant isolation policy above, forced RLS, grants without DELETE
-- (DM8: the application never hard-deletes) and the row audit (increment 136).
-- court.hearing.court_case_id: the court case a hearing is heard under; the existing hearing policy
-- (0022), forced RLS and grants (0023) and row audit cover the new column. The number is 0192
-- although 0193 (increment 250) is already in the journal: 0188 to 0192 were reserved for
-- increments built in parallel, and this journal `when` is later than every entry. The generator's
-- diff also repeated the columns of 0186 (legal_custody) and 0187 (health_record), whose snapshots
-- collide with 0193's; those statements were removed here, and 0192_snapshot.json is the complete
-- schema.
ALTER TABLE court.court_case ADD CONSTRAINT court_case_number_not_blank
  CHECK (length(btrim(court_case_number)) > 0);--> statement-breakpoint
ALTER TABLE court.court_case ADD CONSTRAINT court_case_end_after_start
  CHECK (end_on IS NULL OR end_on >= start_on);--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON court.court_case TO ccwis_app;--> statement-breakpoint
ALTER TABLE court.court_case FORCE ROW LEVEL SECURITY;--> statement-breakpoint
SELECT audit.enable_row_audit('court.court_case');
