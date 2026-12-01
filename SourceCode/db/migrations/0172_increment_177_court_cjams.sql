ALTER TABLE "court"."court_order" ADD COLUMN "outcomes" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "court"."court_order" ADD COLUMN "removal_id" uuid;--> statement-breakpoint
ALTER TABLE "court"."court_order" ADD COLUMN "details" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "court"."hearing" ADD COLUMN "details" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "court"."legal_custody" ADD COLUMN "custodian_person_id" uuid;--> statement-breakpoint
ALTER TABLE "court"."legal_custody" ADD COLUMN "details" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "court"."parental_rights" ADD COLUMN "decision" text;--> statement-breakpoint
ALTER TABLE "court"."parental_rights" ADD COLUMN "details" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "court"."legal_custody" ADD CONSTRAINT "legal_custody_custodian_person_id_person_id_fk" FOREIGN KEY ("custodian_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;