ALTER TABLE "eligibility"."ive_determination" ADD COLUMN "household" jsonb;--> statement-breakpoint
ALTER TABLE "eligibility"."ive_determination" ADD COLUMN "deemed_income" jsonb;--> statement-breakpoint
ALTER TABLE "finance"."ancillary_payment" ADD COLUMN "calculation" jsonb;