ALTER TABLE "casework"."guardianship" ADD COLUMN "secondary_provider_id" uuid;--> statement-breakpoint
ALTER TABLE "casework"."guardianship" ADD COLUMN "application_signatures" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "provider"."provider_member" ADD COLUMN "ssn" text;