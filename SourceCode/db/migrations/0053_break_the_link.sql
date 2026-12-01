ALTER TABLE "casework"."adoption" ADD COLUMN "break_status" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "casework"."adoption" ADD COLUMN "break_court_order_on" date;--> statement-breakpoint
ALTER TABLE "casework"."adoption" ADD COLUMN "adoptive_given_name" text;--> statement-breakpoint
ALTER TABLE "casework"."adoption" ADD COLUMN "adoptive_family_name" text;--> statement-breakpoint
ALTER TABLE "casework"."adoption" ADD COLUMN "break_note" text;--> statement-breakpoint
ALTER TABLE "casework"."adoption" ADD COLUMN "new_person_id" uuid;--> statement-breakpoint
ALTER TABLE "casework"."adoption" ADD COLUMN "adoption_case_id" uuid;--> statement-breakpoint
ALTER TABLE "casework"."case_member" ADD COLUMN "sealed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "casework"."service_case" ADD COLUMN "sealed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "sealed_at" timestamp with time zone;