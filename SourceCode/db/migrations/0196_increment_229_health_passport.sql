CREATE TABLE "casework"."health_passport" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"subject_type" text NOT NULL,
	"subject_id" uuid NOT NULL,
	"provided" text NOT NULL,
	"provided_on" date NOT NULL,
	CONSTRAINT "health_passport_subject_type_check" CHECK ("casework"."health_passport"."subject_type" in ('casework.placement', 'casework.living-arrangement')),
	CONSTRAINT "health_passport_provided_check" CHECK ("casework"."health_passport"."provided" in ('yes', 'no'))
);
--> statement-breakpoint
ALTER TABLE "casework"."health_passport" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "casework"."health_passport" ADD CONSTRAINT "health_passport_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."health_passport" ADD CONSTRAINT "health_passport_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."health_passport" ADD CONSTRAINT "health_passport_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "health_passport_case_idx" ON "casework"."health_passport" USING btree ("case_id","child_person_id");--> statement-breakpoint
CREATE POLICY "health_passport_tenant_isolation" ON "casework"."health_passport" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
-- Increment 229 (reviewed, hand-written below this line; spec part B, B7 "Health Passport"; gap
-- brief ooh-gap-2026-11-05, the 229 row). Needs a second human review (engineering-standard §10.1:
-- migrations and RLS policies).
--
-- casework.health_passport: whether the child's health passport was given to the caregiver of one
-- placement or living arrangement, and the date. It has agency_id, the DM2 columns, the tenant
-- isolation policy above, forced RLS, grants without DELETE (DM8: the application never
-- hard-deletes; a new answer is a new row) and the row audit (increment 136). subject_id names a
-- casework.placement or casework.living_arrangement row of the same case; the API checks it (the
-- two tables cannot share one foreign key). No masking: ids, a yes/no and a date.
--
-- Numbered 0196 (0191 and 0195 are reserved by increments in flight); the journal `when` is later
-- than every existing entry. drizzle-kit was run on a temporary copy of the migrations holding only
-- the latest snapshot (0190), as the 0188/0189/0192/0194 snapshots share a parent; its diff repeated
-- the statements of 0188, 0189, 0192 and 0193 (service log, visitation plan, court case, purchase
-- authorization), which were removed here. 0196_snapshot.json is the complete schema.
GRANT SELECT, INSERT, UPDATE ON casework.health_passport TO ccwis_app;--> statement-breakpoint
ALTER TABLE casework.health_passport FORCE ROW LEVEL SECURITY;--> statement-breakpoint
SELECT audit.enable_row_audit('casework.health_passport');
