ALTER TABLE "casework"."case_member" ADD COLUMN "person_role" text;--> statement-breakpoint
ALTER TABLE "intake"."report_participant" ADD COLUMN "person_role" text;--> statement-breakpoint
ALTER TABLE "investigation"."participant" ADD COLUMN "person_role" text;