ALTER TABLE "intake"."report" ADD COLUMN "reporter_role" text;--> statement-breakpoint
ALTER TABLE "intake"."report" ADD COLUMN "reporter_details" jsonb;--> statement-breakpoint
ALTER TABLE "intake"."report" ADD COLUMN "reporter_unknown" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "intake"."report" ADD COLUMN "acknowledgement_letter" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "intake"."report" ADD COLUMN "incident_date_approximate" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "intake"."report" ADD COLUMN "restricted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "intake"."report_participant" ADD COLUMN "head_of_household" boolean DEFAULT false NOT NULL;