ALTER TABLE "finance"."receivable_transaction" ADD COLUMN "reason" text;--> statement-breakpoint
ALTER TABLE "finance"."receivable_transaction" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "finance"."receivable_transaction" ADD COLUMN "workflow_version" integer;--> statement-breakpoint
ALTER TABLE "finance"."receivable_transaction" ADD COLUMN "submitted_by" uuid;--> statement-breakpoint
ALTER TABLE "finance"."receivable_transaction" ADD COLUMN "decided_by" uuid;--> statement-breakpoint
ALTER TABLE "finance"."receivable_transaction" ADD COLUMN "decision_note" text;