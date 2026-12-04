CREATE TABLE "documents"."document_annotation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"shapes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"label" text,
	"comment" text
);
--> statement-breakpoint
ALTER TABLE "documents"."document_annotation" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "documents"."document_annotation" ADD CONSTRAINT "document_annotation_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents"."document_annotation" ADD CONSTRAINT "document_annotation_document_id_document_id_fk" FOREIGN KEY ("document_id") REFERENCES "documents"."document"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "document_annotation_document_idx" ON "documents"."document_annotation" USING btree ("document_id");--> statement-breakpoint
CREATE POLICY "document_annotation_tenant_isolation" ON "documents"."document_annotation" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
-- CCWIS Field mobile app, photo annotations (API contract §9, file.annotate; C20; MOB-ATT-07;
-- reviewed, hand-written below this line): grants, forced RLS and the row audit, as for 0223.
-- ccwis_app reads and writes, never deletes: a new save of an annotation replaces its marks and
-- raises its version; the photo itself never changes.
-- Numbered 0226; the journal `when` is later than every existing entry. drizzle-kit was run on a
-- temporary copy of the migrations holding only the latest snapshot (0225).
GRANT SELECT, INSERT, UPDATE ON documents.document_annotation TO ccwis_app;--> statement-breakpoint
ALTER TABLE documents.document_annotation FORCE ROW LEVEL SECURITY;--> statement-breakpoint
SELECT audit.enable_row_audit('documents.document_annotation');
