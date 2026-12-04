CREATE TABLE "mobile"."body_diagram" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"case_kind" text NOT NULL,
	"case_id" uuid NOT NULL,
	"contact_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"status" text DEFAULT 'submitted' NOT NULL,
	"no_visible_injuries" boolean NOT NULL,
	"previous_id" uuid,
	"captured_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mobile"."body_diagram" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mobile"."body_marker" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"diagram_id" uuid NOT NULL,
	"outline_id" text NOT NULL,
	"outline_version" integer NOT NULL,
	"view" text NOT NULL,
	"x" double precision NOT NULL,
	"y" double precision NOT NULL,
	"region" text NOT NULL,
	"types" text[] NOT NULL,
	"length_cm" double precision,
	"width_cm" double precision,
	"colour" text,
	"pattern" text,
	"count" integer,
	"description" text,
	"child_statement" text,
	"caregiver_explanation" text,
	"observed_at" timestamp with time zone NOT NULL,
	"observed_by" uuid NOT NULL,
	"photo_ids" uuid[] DEFAULT '{}' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mobile"."body_marker" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "mobile"."body_diagram" ADD CONSTRAINT "body_diagram_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile"."body_marker" ADD CONSTRAINT "body_marker_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile"."body_marker" ADD CONSTRAINT "body_marker_diagram_id_body_diagram_id_fk" FOREIGN KEY ("diagram_id") REFERENCES "mobile"."body_diagram"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "body_diagram_contact_idx" ON "mobile"."body_diagram" USING btree ("agency_id","contact_id","child_person_id");--> statement-breakpoint
CREATE UNIQUE INDEX "body_diagram_previous_uq" ON "mobile"."body_diagram" USING btree ("previous_id") WHERE previous_id is not null;--> statement-breakpoint
CREATE INDEX "body_marker_diagram_idx" ON "mobile"."body_marker" USING btree ("diagram_id");--> statement-breakpoint
CREATE POLICY "body_diagram_tenant_isolation" ON "mobile"."body_diagram" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "body_marker_tenant_isolation" ON "mobile"."body_marker" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
-- CCWIS Field mobile app, child body diagrams (technical documentation §11, §10 C8; MOB-BODY;
-- reviewed, hand-written below this line): grants, forced RLS and the row audit, as for 0223.
-- ccwis_app reads and writes, never deletes (DM8): a corrected diagram keeps its row. Who may use
-- the diagram, and the final injury lists, are decision D12 and question Q-153-2; until they are
-- settled no product role holds the injury-media category that saving one needs.
-- Numbered 0225; the journal `when` is later than every existing entry. drizzle-kit was run on a
-- temporary copy of the migrations holding only the latest snapshot (0224).
GRANT USAGE ON SCHEMA mobile TO ccwis_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON mobile.body_diagram, mobile.body_marker TO ccwis_app;--> statement-breakpoint
ALTER TABLE mobile.body_diagram FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE mobile.body_marker FORCE ROW LEVEL SECURITY;--> statement-breakpoint
SELECT audit.enable_row_audit('mobile.body_diagram');--> statement-breakpoint
SELECT audit.enable_row_audit('mobile.body_marker');
