CREATE TABLE "person"."person_merge" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"deleted_at" timestamp with time zone,
	"agency_id" uuid NOT NULL,
	"survivor_id" uuid NOT NULL,
	"merged_id" uuid NOT NULL,
	"status" text NOT NULL,
	"reason" text NOT NULL,
	"requested_by" uuid NOT NULL,
	"requested_at" timestamp with time zone NOT NULL,
	"requested_to" uuid,
	"decision_note" text,
	"merged_by" uuid,
	"merged_at" timestamp with time zone,
	"unmerge_reason" text,
	"unmerged_by" uuid,
	"unmerged_at" timestamp with time zone,
	"moves" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "person"."person_merge" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "merged_into_id" uuid;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "merged_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "person"."person_merge" ADD CONSTRAINT "person_merge_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person"."person_merge" ADD CONSTRAINT "person_merge_survivor_id_person_id_fk" FOREIGN KEY ("survivor_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person"."person_merge" ADD CONSTRAINT "person_merge_merged_id_person_id_fk" FOREIGN KEY ("merged_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "person_merge_survivor_idx" ON "person"."person_merge" USING btree ("survivor_id");--> statement-breakpoint
CREATE INDEX "person_merge_merged_idx" ON "person"."person_merge" USING btree ("merged_id");--> statement-breakpoint
CREATE POLICY "person_merge_tenant_isolation" ON "person"."person_merge" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);