ALTER TABLE "casework"."placement" ADD COLUMN "location" text;--> statement-breakpoint
ALTER TABLE "casework"."placement" ADD COLUMN "jurisdiction" text;--> statement-breakpoint
ALTER TABLE "casework"."removal_episode" ADD COLUMN "environment_at_removal" text;--> statement-breakpoint
ALTER TABLE "casework"."removal_episode" ADD COLUMN "trafficking_before" text;--> statement-breakpoint
ALTER TABLE "casework"."removal_episode" ADD COLUMN "trafficking_before_reported_on" date;--> statement-breakpoint
ALTER TABLE "casework"."removal_episode" ADD COLUMN "trafficking_in_care" text;--> statement-breakpoint
ALTER TABLE "casework"."removal_episode" ADD COLUMN "trafficking_in_care_report_dates" date[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "casework"."removal_episode" ADD COLUMN "exit_transfer_agency" text;