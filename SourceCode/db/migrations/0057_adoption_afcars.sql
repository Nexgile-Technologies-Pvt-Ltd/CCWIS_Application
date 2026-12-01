ALTER TABLE "casework"."adoption" ADD COLUMN "adoptive_marital_status" text;--> statement-breakpoint
ALTER TABLE "casework"."adoption" ADD COLUMN "adoptive_relationship" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "casework"."adoption" ADD COLUMN "adoption_jurisdiction" text;