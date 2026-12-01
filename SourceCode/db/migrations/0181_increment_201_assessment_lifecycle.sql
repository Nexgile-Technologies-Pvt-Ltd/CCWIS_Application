-- Increment 201 (reviewed): assessment lifecycle parity on the CPS case and the service case.
-- The service-case assessment gets what the CPS one has (routing, the supervisor's signature and
-- reviewed date, soft delete); both get copied_from (A-8 copy), document_ids (A-18 checklist uploads)
-- and one status vocabulary with the new 'completed' (A-4: a template completed on save).
-- No new table: RLS policies are unchanged (existing tenant_isolation policies cover the new columns).
ALTER TABLE "casework"."case_assessment" ADD COLUMN "routed_to" uuid;--> statement-breakpoint
ALTER TABLE "casework"."case_assessment" ADD COLUMN "supervisor_signature" text;--> statement-breakpoint
ALTER TABLE "casework"."case_assessment" ADD COLUMN "reviewed_on" date;--> statement-breakpoint
ALTER TABLE "casework"."case_assessment" ADD COLUMN "copied_from" uuid;--> statement-breakpoint
ALTER TABLE "casework"."case_assessment" ADD COLUMN "document_ids" uuid[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "casework"."case_assessment" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "investigation"."assessment" ADD COLUMN "copied_from" uuid;--> statement-breakpoint
ALTER TABLE "investigation"."assessment" ADD COLUMN "document_ids" uuid[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "casework"."case_assessment" ADD CONSTRAINT "case_assessment_status_check" CHECK ("status" in ('draft', 'submitted', 'approved', 'returned', 'completed'));--> statement-breakpoint
ALTER TABLE "investigation"."assessment" ADD CONSTRAINT "assessment_status_check" CHECK ("status" in ('draft', 'submitted', 'approved', 'returned', 'completed'));--> statement-breakpoint
-- The supervisor's drawn signature is not copied into the row audit (as on the CPS assessment).
SELECT audit.enable_row_audit('casework.case_assessment', ARRAY['supervisor_signature']);
