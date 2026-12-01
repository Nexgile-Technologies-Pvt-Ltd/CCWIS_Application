ALTER TABLE "casework"."permanency_plan" ADD COLUMN "concurrent_set_on" date;--> statement-breakpoint
ALTER TABLE "casework"."permanency_plan" ADD COLUMN "primary_comments" text;--> statement-breakpoint
ALTER TABLE "casework"."permanency_plan" ADD COLUMN "concurrent_comments" text;--> statement-breakpoint
ALTER TABLE "casework"."permanency_plan" ADD COLUMN "achieved_on" date;--> statement-breakpoint
ALTER TABLE "casework"."permanency_plan" ADD COLUMN "questions_response_id" uuid;--> statement-breakpoint
ALTER TABLE "casework"."service_case" ADD COLUMN "connected_report_ids" uuid[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "casework"."adoption" ADD COLUMN "planning_response_id" uuid;--> statement-breakpoint
ALTER TABLE "casework"."guardianship" ADD COLUMN "application_response_id" uuid;--> statement-breakpoint
ALTER TABLE "casework"."guardianship" ADD COLUMN "application_status" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "casework"."guardianship" ADD COLUMN "disclosure_response_id" uuid;--> statement-breakpoint
ALTER TABLE "casework"."guardianship" ADD COLUMN "disclosure_status" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "casework"."guardianship" ADD COLUMN "closing_completed_on" date;