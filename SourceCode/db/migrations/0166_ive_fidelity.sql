ALTER TABLE "eligibility"."ive_determination" ADD COLUMN "outcome_basis" jsonb;--> statement-breakpoint
ALTER TABLE "eligibility"."ive_determination" ADD COLUMN "specialist_signature" text;--> statement-breakpoint
ALTER TABLE "eligibility"."ive_determination" ADD COLUMN "specialist_signed_on" date;--> statement-breakpoint
ALTER TABLE "eligibility"."ive_determination" ADD COLUMN "supervisor_signature" text;--> statement-breakpoint
ALTER TABLE "eligibility"."ive_determination" ADD COLUMN "supervisor_signed_on" date;