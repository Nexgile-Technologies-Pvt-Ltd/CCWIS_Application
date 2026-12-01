ALTER TABLE "icpc"."icpc_request" ADD COLUMN "priority" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "icpc"."icpc_request" ADD COLUMN "priority_reason" text;--> statement-breakpoint
ALTER TABLE "icpc"."icpc_request" ADD COLUMN "priority_order_on" date;--> statement-breakpoint
ALTER TABLE "icpc"."icpc_request" ADD COLUMN "copied_from_id" uuid;--> statement-breakpoint
ALTER TABLE "icpc"."icpc_request" ADD COLUMN "placement_status" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "icpc"."icpc_request" ADD COLUMN "closure_reason" text;--> statement-breakpoint
ALTER TABLE "icpc"."icpc_request" ADD COLUMN "closure_sent_on" date;--> statement-breakpoint
-- Increment 180 (reviewed by hand): the new columns are covered by icpc_request's existing RLS
-- policy, grants and row audit; no backfill (every existing request is not a priority request).
SELECT 1;