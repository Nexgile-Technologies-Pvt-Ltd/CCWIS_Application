ALTER TABLE "casework"."living_arrangement" ALTER COLUMN "episode_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "casework"."removal_episode" ALTER COLUMN "caretaker_structure" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "casework"."living_arrangement" ADD COLUMN "child_person_id" uuid;--> statement-breakpoint
ALTER TABLE "casework"."living_arrangement" ADD COLUMN "primary_caregiver_person_id" uuid;--> statement-breakpoint
ALTER TABLE "casework"."living_arrangement" ADD COLUMN "secondary_caregiver_person_id" uuid;--> statement-breakpoint
ALTER TABLE "casework"."living_arrangement" ADD COLUMN "details" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "casework"."placement" ADD COLUMN "details" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "casework"."placement" ADD COLUMN "pending_action" text;--> statement-breakpoint
ALTER TABLE "casework"."placement" ADD COLUMN "revision" jsonb;--> statement-breakpoint
ALTER TABLE "casework"."placement" ADD COLUMN "exit_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "casework"."placement" ADD COLUMN "exit_type" text;--> statement-breakpoint
ALTER TABLE "casework"."placement" ADD COLUMN "exit_reason" text;--> statement-breakpoint
ALTER TABLE "casework"."placement" ADD COLUMN "exit_comments" text;--> statement-breakpoint
ALTER TABLE "casework"."placement" ADD COLUMN "void_reason" text;--> statement-breakpoint
ALTER TABLE "casework"."removal_episode" ADD COLUMN "circumstance_answers" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "casework"."removal_episode" ADD COLUMN "removed_from_primary_person_id" uuid;--> statement-breakpoint
ALTER TABLE "casework"."removal_episode" ADD COLUMN "removed_from_secondary_person_id" uuid;--> statement-breakpoint
ALTER TABLE "casework"."removal_episode" ADD COLUMN "cjams" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "casework"."living_arrangement" ADD CONSTRAINT "living_arrangement_child_person_id_person_id_fk" FOREIGN KEY ("child_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Hand-written backfill (increment 176): the child of every existing living arrangement, from its removal.
UPDATE "casework"."living_arrangement" AS la SET "child_person_id" = ep."child_person_id" FROM "casework"."removal_episode" AS ep WHERE ep."id" = la."episode_id" AND la."child_person_id" IS NULL;