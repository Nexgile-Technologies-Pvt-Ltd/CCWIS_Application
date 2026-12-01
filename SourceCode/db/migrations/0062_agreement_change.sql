CREATE TABLE "finance"."agreement_change" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"agreement_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"effective_on" date NOT NULL,
	"monthly_cents" integer,
	"extend_to" date,
	"payee" text,
	"reason" text NOT NULL,
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"submitted_by" uuid,
	"decided_by" uuid,
	"decision_note" text
);
--> statement-breakpoint
ALTER TABLE "finance"."agreement_change" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "finance"."agreement_change" ADD CONSTRAINT "agreement_change_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."agreement_change" ADD CONSTRAINT "agreement_change_agreement_id_assistance_agreement_id_fk" FOREIGN KEY ("agreement_id") REFERENCES "finance"."assistance_agreement"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "agreement_change_tenant_isolation" ON "finance"."agreement_change" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);