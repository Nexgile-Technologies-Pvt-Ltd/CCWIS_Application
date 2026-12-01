ALTER TABLE "casework"."living_arrangement" ADD COLUMN "status" text DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE "casework"."living_arrangement" ADD COLUMN "decision_note" text;