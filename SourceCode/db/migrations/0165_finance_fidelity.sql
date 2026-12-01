CREATE TABLE "finance"."receivable_payment_plan" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"receivable_id" uuid NOT NULL,
	"option" text NOT NULL,
	"percent" integer NOT NULL,
	"monthly_cents" integer NOT NULL,
	"months" integer NOT NULL,
	"balance_cents" integer NOT NULL,
	"start_on" date NOT NULL,
	"end_on" date NOT NULL,
	"reasons" text,
	"status" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "finance"."receivable_payment_plan" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "finance"."receivable" ADD COLUMN "original_payment_type" text;--> statement-breakpoint
ALTER TABLE "finance"."receivable" ADD COLUMN "original_payment_id" uuid;--> statement-breakpoint
ALTER TABLE "finance"."receivable" ADD COLUMN "client_person_id" uuid;--> statement-breakpoint
ALTER TABLE "finance"."receivable" ADD COLUMN "identified_on" date;--> statement-breakpoint
ALTER TABLE "finance"."receivable" ADD COLUMN "service_from" date;--> statement-breakpoint
ALTER TABLE "finance"."receivable" ADD COLUMN "service_to" date;--> statement-breakpoint
ALTER TABLE "finance"."receivable" ADD COLUMN "collection_status" text;--> statement-breakpoint
ALTER TABLE "finance"."receivable" ADD COLUMN "collection_status_on" date;--> statement-breakpoint
ALTER TABLE "finance"."receivable_transaction" ADD COLUMN "payment_type" text;--> statement-breakpoint
ALTER TABLE "finance"."receivable_payment_plan" ADD CONSTRAINT "receivable_payment_plan_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."receivable_payment_plan" ADD CONSTRAINT "receivable_payment_plan_receivable_id_receivable_id_fk" FOREIGN KEY ("receivable_id") REFERENCES "finance"."receivable"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "receivable_payment_plan_tenant_isolation" ON "finance"."receivable_payment_plan" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
-- Reviewed custom SQL (increment 169; engineering-standard §6.3; ADR-0007; DM8): ccwis_app reads and
-- writes payment plans, never deletes; RLS is forced; every change is captured in the row audit.
GRANT SELECT, INSERT, UPDATE ON finance.receivable_payment_plan TO ccwis_app;--> statement-breakpoint
ALTER TABLE finance.receivable_payment_plan FORCE ROW LEVEL SECURITY;--> statement-breakpoint
SELECT audit.enable_row_audit('finance.receivable_payment_plan');--> statement-breakpoint
-- Backfill (increment 169): a receivable identified before increment 169 was identified when entered.
UPDATE finance.receivable SET identified_on = (created_at AT TIME ZONE 'UTC')::date WHERE identified_on IS NULL;
