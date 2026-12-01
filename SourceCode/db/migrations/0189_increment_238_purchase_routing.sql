ALTER TABLE "finance"."purchase_authorization" ADD COLUMN "assigned_to" uuid;--> statement-breakpoint
ALTER TABLE "finance"."purchase_authorization" ADD COLUMN "supervisor_note" text;--> statement-breakpoint
ALTER TABLE "finance"."purchase_authorization" ADD COLUMN "payment_method" text;
-- Increment 238 (reviewed; OOH-42..44, part B13). Generated against the 0193 snapshot (the parallel
-- 0186 and 0187 snapshots were moved aside for the generate, so their own statements were removed
-- here). Three nullable columns, metadata-only in PostgreSQL 11+ (no table rewrite): the user the
-- waiting approval level was sent to (null: everyone with the level's approver role), the worker's
-- note to the case supervisor and the payment method chosen at payment approval. The table keeps
-- its tenant isolation policy (0067), forced RLS, grants (0068) and its row audit
-- (audit.enable_row_audit, increment 136), which capture the new columns with the rest of the row.
