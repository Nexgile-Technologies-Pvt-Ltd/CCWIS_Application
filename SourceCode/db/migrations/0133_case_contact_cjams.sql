ALTER TABLE "casework"."case_contact" ADD COLUMN "purposes" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "casework"."case_contact" ADD COLUMN "location_code" text;--> statement-breakpoint
ALTER TABLE "casework"."case_contact" ADD COLUMN "ended_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "casework"."case_contact" ADD COLUMN "direction" text;--> statement-breakpoint
ALTER TABLE "casework"."case_contact" ADD COLUMN "completed" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "casework"."case_contact" ADD COLUMN "subject_person_ids" uuid[] DEFAULT '{}' NOT NULL;