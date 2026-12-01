ALTER TABLE "intake"."report" ADD COLUMN "decided_delay_reason" text;--> statement-breakpoint
ALTER TABLE "workflow"."approval_request" ADD COLUMN "assigned_to" uuid;