CREATE TABLE "documents"."document_version" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"content_type" text NOT NULL,
	"size_bytes" bigint,
	"object_key" text NOT NULL,
	"sha256" text,
	"scan_status" "documents"."scan_status" DEFAULT 'pending' NOT NULL,
	"scan_engine" text,
	"scanned_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"change_note" text
);
--> statement-breakpoint
ALTER TABLE "documents"."document_version" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "documents"."legal_hold" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"scope" text NOT NULL,
	"document_id" uuid,
	"subject_type" text,
	"subject_id" uuid,
	"reason" text NOT NULL,
	"released_at" timestamp with time zone,
	"released_by" uuid,
	"release_reason" text
);
--> statement-breakpoint
ALTER TABLE "documents"."legal_hold" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "documents"."document" ADD COLUMN "index_fields" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "documents"."document" ADD COLUMN "about_person_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
ALTER TABLE "documents"."document" ADD COLUMN "current_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "documents"."document" ADD COLUMN "delete_reason" text;--> statement-breakpoint
ALTER TABLE "documents"."document" ADD COLUMN "purged_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "documents"."document_version" ADD CONSTRAINT "document_version_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents"."document_version" ADD CONSTRAINT "document_version_document_id_document_id_fk" FOREIGN KEY ("document_id") REFERENCES "documents"."document"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents"."legal_hold" ADD CONSTRAINT "legal_hold_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents"."legal_hold" ADD CONSTRAINT "legal_hold_document_id_document_id_fk" FOREIGN KEY ("document_id") REFERENCES "documents"."document"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "document_version_uq" ON "documents"."document_version" USING btree ("document_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "document_version_object_key_uq" ON "documents"."document_version" USING btree ("object_key");--> statement-breakpoint
CREATE INDEX "legal_hold_active_idx" ON "documents"."legal_hold" USING btree ("subject_type","subject_id") WHERE released_at is null;--> statement-breakpoint
CREATE POLICY "document_version_tenant_isolation" ON "documents"."document_version" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "legal_hold_tenant_isolation" ON "documents"."legal_hold" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
-- Reviewed custom part (increment 161; engineering-standard §6.3; increment 136). Hand-written:
-- grants, FORCE row-level security, the version-1 backfill and the row audit. The documents schema's
-- default privileges already grant SELECT, INSERT, UPDATE; repeated so this file stands alone.
GRANT SELECT, INSERT, UPDATE ON documents.document_version, documents.legal_hold TO ccwis_app;--> statement-breakpoint
ALTER TABLE documents.document_version FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE documents.legal_hold FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- Every existing document gets its version 1: the file it already points at.
INSERT INTO documents.document_version (id, agency_id, document_id, number, content_type, size_bytes,
    object_key, sha256, scan_status, scan_engine, scanned_at, completed_at, created_at, created_by,
    updated_at, updated_by)
SELECT gen_random_uuid(), d.agency_id, d.id, 1, d.content_type, d.size_bytes, d.object_key, d.sha256,
       d.scan_status, d.scan_engine, d.scanned_at, d.completed_at, d.created_at, d.created_by,
       d.updated_at, d.updated_by
  FROM documents.document d
 WHERE NOT EXISTS (SELECT 1 FROM documents.document_version v WHERE v.document_id = d.id);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS document_about_person_idx ON documents.document USING gin (about_person_ids);--> statement-breakpoint
SELECT audit.enable_row_audit('documents.document_version');--> statement-breakpoint
SELECT audit.enable_row_audit('documents.legal_hold');