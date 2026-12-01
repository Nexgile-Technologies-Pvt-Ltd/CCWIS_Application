ALTER TABLE "eligibility"."assistance_determination" ADD COLUMN "resubmitted_by" uuid;--> statement-breakpoint
ALTER TABLE "eligibility"."assistance_determination" ADD COLUMN "resubmission_signature" text;--> statement-breakpoint
ALTER TABLE "eligibility"."assistance_determination" ADD COLUMN "resubmission_signed_on" date;--> statement-breakpoint
ALTER TABLE "provider"."provider_ref" ADD COLUMN "address" text;