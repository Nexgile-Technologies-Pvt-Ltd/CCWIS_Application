ALTER TABLE "person"."contact_method" ADD COLUMN "email_type" text;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "middle_name" text;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "mother_married" text;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "icwa_inquiry" text;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "icwa_under_definition" text;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "secondary_citizenship" text;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "sex_offender_checked" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "judiciary_case_search" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "safe_haven_baby" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "birth_match" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "substance_exposed_newborn" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "sen_history" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "person"."person_address" ADD COLUMN "household_member" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "person"."person_address" ADD COLUMN "known_danger" text;--> statement-breakpoint
ALTER TABLE "person"."person_address" ADD COLUMN "approximate_duration" text;--> statement-breakpoint
ALTER TABLE "person"."person_address" ADD COLUMN "is_current" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Increment 149 (reviewed by hand): an open home address was the current one before the explicit
-- "Current Address" choice; mark it so the address cards show the same current address.
UPDATE "person"."person_address" SET "is_current" = true WHERE "type" = 'home' AND "to_on" IS NULL AND "deleted_at" IS NULL;
