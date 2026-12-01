CREATE TABLE "finance"."assistance_suspension" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"agreement_id" uuid NOT NULL,
	"from_on" date NOT NULL,
	"to_on" date,
	"reason" text NOT NULL,
	"source" text NOT NULL,
	"removal_id" uuid,
	"note" text
);
--> statement-breakpoint
ALTER TABLE "finance"."assistance_suspension" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "finance"."assistance_agreement" ADD COLUMN "last_reviewed_on" date;--> statement-breakpoint
ALTER TABLE "finance"."assistance_agreement" ADD COLUMN "review_note" text;--> statement-breakpoint
ALTER TABLE "finance"."assistance_suspension" ADD CONSTRAINT "assistance_suspension_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."assistance_suspension" ADD CONSTRAINT "assistance_suspension_agreement_id_assistance_agreement_id_fk" FOREIGN KEY ("agreement_id") REFERENCES "finance"."assistance_agreement"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "assistance_suspension_tenant_isolation" ON "finance"."assistance_suspension" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);