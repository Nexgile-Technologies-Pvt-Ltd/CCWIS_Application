ALTER TABLE "casework"."placement" ADD COLUMN "exception_reason" text;--> statement-breakpoint
ALTER TABLE "casework"."removal_episode" ADD COLUMN "needs_response_id" uuid;