CREATE SCHEMA "esign";
--> statement-breakpoint
CREATE TABLE "esign"."signature" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"envelope_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"role" text NOT NULL,
	"name" text NOT NULL,
	"person_id" uuid,
	"delivery" text NOT NULL,
	"status" text NOT NULL,
	"method" text,
	"typed_name" text,
	"drawn_image" text,
	"identity_check" text,
	"attested" boolean,
	"signed_sha256" text,
	"signed_at" timestamp with time zone,
	"captured_by" uuid,
	"decline_reason" text
);
--> statement-breakpoint
ALTER TABLE "esign"."signature" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "esign"."signature_envelope" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"child_person_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"document_sha256" text NOT NULL,
	"title" text NOT NULL,
	"status" text NOT NULL,
	"workflow_version" integer NOT NULL,
	"sent_at" timestamp with time zone,
	"executed_at" timestamp with time zone,
	"executed_by" uuid,
	"void_reason" text,
	"decision_note" text
);
--> statement-breakpoint
ALTER TABLE "esign"."signature_envelope" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "esign"."signature" ADD CONSTRAINT "signature_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "esign"."signature" ADD CONSTRAINT "signature_envelope_id_signature_envelope_id_fk" FOREIGN KEY ("envelope_id") REFERENCES "esign"."signature_envelope"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "esign"."signature_envelope" ADD CONSTRAINT "signature_envelope_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "esign"."signature_envelope" ADD CONSTRAINT "signature_envelope_case_id_service_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "casework"."service_case"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "esign"."signature_envelope" ADD CONSTRAINT "signature_envelope_document_id_document_id_fk" FOREIGN KEY ("document_id") REFERENCES "documents"."document"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "signature_tenant_isolation" ON "esign"."signature" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "signature_envelope_tenant_isolation" ON "esign"."signature_envelope" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);