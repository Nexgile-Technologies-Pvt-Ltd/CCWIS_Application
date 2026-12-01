ALTER TABLE "casework"."adoption" ADD COLUMN "break_agreement_signed_on" date;--> statement-breakpoint
ALTER TABLE "court"."legal_action" ADD COLUMN "other_client_person_ids" uuid[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "court"."legal_action" ADD COLUMN "details" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "provider"."provider_ref" ADD COLUMN "search_attributes" jsonb DEFAULT '{}'::jsonb NOT NULL;