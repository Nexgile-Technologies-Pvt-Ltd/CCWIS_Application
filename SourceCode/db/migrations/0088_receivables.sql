CREATE TABLE "finance"."receivable" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"receivable_number" text,
	"provider_ref_id" uuid NOT NULL,
	"case_id" uuid,
	"source" text NOT NULL,
	"source_run_id" uuid,
	"reason" text NOT NULL,
	"note" text NOT NULL,
	"original_cents" integer NOT NULL,
	"balance_cents" integer NOT NULL,
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"submitted_by" uuid,
	"decided_by" uuid,
	"decision_note" text
);
--> statement-breakpoint
ALTER TABLE "finance"."receivable" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "finance"."receivable_transaction" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"receivable_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"received_on" date NOT NULL,
	"method" text NOT NULL,
	"reference" text,
	"run_id" uuid,
	"status" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "finance"."receivable_transaction" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "finance"."payment_run" ADD COLUMN "offset_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "finance"."payment_run" ADD COLUMN "receivable_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "finance"."receivable" ADD CONSTRAINT "receivable_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."receivable" ADD CONSTRAINT "receivable_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."receivable" ADD CONSTRAINT "receivable_source_run_id_payment_run_id_fk" FOREIGN KEY ("source_run_id") REFERENCES "finance"."payment_run"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."receivable_transaction" ADD CONSTRAINT "receivable_transaction_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."receivable_transaction" ADD CONSTRAINT "receivable_transaction_receivable_id_receivable_id_fk" FOREIGN KEY ("receivable_id") REFERENCES "finance"."receivable"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance"."receivable_transaction" ADD CONSTRAINT "receivable_transaction_run_id_payment_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "finance"."payment_run"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "receivable_number_uq" ON "finance"."receivable" USING btree ("agency_id","receivable_number");--> statement-breakpoint
CREATE POLICY "receivable_tenant_isolation" ON "finance"."receivable" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "receivable_transaction_tenant_isolation" ON "finance"."receivable_transaction" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);