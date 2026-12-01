ALTER TABLE "intake"."report" ADD COLUMN "purpose" text DEFAULT 'cps' NOT NULL;--> statement-breakpoint
ALTER TABLE "intake"."report" ADD COLUMN "details_response_id" uuid;