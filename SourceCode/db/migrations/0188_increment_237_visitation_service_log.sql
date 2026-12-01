ALTER TABLE "casework"."visitation_plan" ALTER COLUMN "visitor" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "casework"."visitation_plan" ALTER COLUMN "frequency" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "casework"."service_log" ADD COLUMN "kind" text DEFAULT 'agency' NOT NULL;--> statement-breakpoint
ALTER TABLE "casework"."service_log" ADD COLUMN "provider_id" uuid;--> statement-breakpoint
ALTER TABLE "casework"."service_log" ADD COLUMN "service_type" text;--> statement-breakpoint
ALTER TABLE "casework"."service_log" ADD COLUMN "program_assignment_id" uuid;--> statement-breakpoint
ALTER TABLE "casework"."service_log" ADD COLUMN "referred_on" date;--> statement-breakpoint
ALTER TABLE "casework"."service_log" ADD COLUMN "frequency" text;--> statement-breakpoint
ALTER TABLE "casework"."service_log" ADD COLUMN "duration" text;--> statement-breakpoint
ALTER TABLE "casework"."service_log" ADD COLUMN "estimated_start" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "casework"."service_log" ADD COLUMN "estimated_end" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "casework"."service_log" ADD COLUMN "end_reason" text;--> statement-breakpoint
ALTER TABLE "casework"."visitation_plan" ADD COLUMN "person_ids" uuid[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "casework"."visitation_plan" ADD COLUMN "court_ordered" text;--> statement-breakpoint
ALTER TABLE "casework"."visitation_plan" ADD COLUMN "no_visits" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "casework"."visitation_plan" ADD COLUMN "conditions" text;--> statement-breakpoint
ALTER TABLE "casework"."visitation_plan" ADD COLUMN "conditions_explanation" text;--> statement-breakpoint
ALTER TABLE "casework"."visitation_plan" ADD COLUMN "duration" text;--> statement-breakpoint
ALTER TABLE "casework"."visitation_plan" ADD COLUMN "schedule_explanation" text;--> statement-breakpoint
ALTER TABLE "casework"."visitation_plan" ADD COLUMN "locations" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "casework"."visitation_plan" ADD COLUMN "child_transport" text;--> statement-breakpoint
ALTER TABLE "casework"."visitation_plan" ADD COLUMN "child_transport_explanation" text;--> statement-breakpoint
ALTER TABLE "casework"."visitation_plan" ADD COLUMN "parent_transport" text;--> statement-breakpoint
ALTER TABLE "casework"."visitation_plan" ADD COLUMN "parent_transport_explanation" text;--> statement-breakpoint
ALTER TABLE "casework"."service_log" ADD CONSTRAINT "service_log_provider_id_provider_ref_id_fk" FOREIGN KEY ("provider_id") REFERENCES "provider"."provider_ref"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."service_log" ADD CONSTRAINT "service_log_program_assignment_id_program_assignment_id_fk" FOREIGN KEY ("program_assignment_id") REFERENCES "person"."program_assignment"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casework"."service_log" ADD CONSTRAINT "service_log_kind" CHECK (kind IN ('vendor', 'agency'));--> statement-breakpoint
ALTER TABLE "casework"."service_log" ADD CONSTRAINT "service_log_estimated_order" CHECK (estimated_start IS NULL OR estimated_end IS NULL OR estimated_end > estimated_start);--> statement-breakpoint
-- Increment 237 (reviewed, hand-written below this line; spec part A OOH-39 and OOH-41, part B B12
-- and B13; gap part A row 237). Needs a second human review (engineering-standard §10.1: migrations).
--
-- Numbered 0188 as the gap brief plans; drizzle-kit numbered it 0194 because 0193 (increment 250)
-- merged first. The journal `when` is later than every existing entry (0193 included), so the
-- migrator applies it after them whatever order they merge in. drizzle-kit refuses to generate while
-- 0181/0182 and 0186/0187/0193 share parent snapshots; those were moved aside for the one generate
-- command and put back. The generated diff also repeated 0186's and 0187's columns (their snapshots
-- were aside); those three statements were removed by hand.
--
-- Visitation plan (B12): Person Involved (person ids on the case), Court Ordered?, No visits
-- allowed?, Conditions with Comments, Visit Duration with its Explain, several Locations, child and
-- visitor transportation each with an Explain. The free-text visitor and the frequency become
-- optional: Person Involved replaces the visitor, and a plan with no visits allowed has no frequency.
-- Existing rows keep their visitor and frequency and get empty lists and no_visits = false.
--
-- Service log (B13): the kind (vendor = Vendor services, paid; agency = Agency provided, unpaid;
-- existing rows are agency), the provider (provider.provider_ref), the service type code, the
-- program name (person.program_assignment), the date referred, frequency, duration, the estimated
-- begin and end as instants, and the service end reason code. The API refuses overlapping
-- estimated periods of one client's same service (decision table casework.service-log-fields);
-- the checks below keep the kind closed and an estimated end after its begin for values written
-- outside the API.
--
-- No new table. casework.visitation_plan and casework.service_log keep their tenant isolation
-- policies, forced RLS and grants and their row audit (audit.enable_row_audit, increment 136), which
-- capture the new columns with the rest of the row; db/test/rls-casework-237.int.spec.ts asserts it.
-- Nothing here is masked: person and provider ids, codes and free text the worker writes about the
-- plan, as in the columns these tables already have.
