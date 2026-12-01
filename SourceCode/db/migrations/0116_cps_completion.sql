ALTER TABLE "investigation"."allegation_finding" ADD COLUMN "elements_response_id" uuid;--> statement-breakpoint
ALTER TABLE "investigation"."investigation" ADD COLUMN "explanations_response_id" uuid;--> statement-breakpoint
ALTER TABLE "investigation"."investigation" ADD COLUMN "recommendation" text;--> statement-breakpoint
ALTER TABLE "investigation"."participant" ADD COLUMN "confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "investigation"."participant" ADD COLUMN "confirmed_by" uuid;