CREATE TABLE "investigation"."finding_notice" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"investigation_id" uuid NOT NULL,
	"recipient_type" text NOT NULL,
	"person_id" uuid,
	"recipient_name" text NOT NULL,
	"template" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"appeal_by" date,
	"prepared_at" timestamp with time zone NOT NULL,
	"sent_on" date,
	"method" text
);
--> statement-breakpoint
ALTER TABLE "investigation"."finding_notice" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "investigation"."finding_notice" ADD CONSTRAINT "finding_notice_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investigation"."finding_notice" ADD CONSTRAINT "finding_notice_investigation_id_investigation_id_fk" FOREIGN KEY ("investigation_id") REFERENCES "investigation"."investigation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investigation"."finding_notice" ADD CONSTRAINT "finding_notice_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "finding_notice_uq" ON "investigation"."finding_notice" USING btree ("investigation_id","recipient_type","recipient_name","template");--> statement-breakpoint
CREATE POLICY "finding_notice_tenant_isolation" ON "investigation"."finding_notice" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);