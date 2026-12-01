ALTER TABLE "casework"."service_agreement" ADD COLUMN "collateral_ids" uuid[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "casework"."service_agreement" ADD COLUMN "case_associate_id" uuid;--> statement-breakpoint
ALTER TABLE "workflow"."approval_request" ADD COLUMN "details" jsonb DEFAULT '{}'::jsonb NOT NULL;