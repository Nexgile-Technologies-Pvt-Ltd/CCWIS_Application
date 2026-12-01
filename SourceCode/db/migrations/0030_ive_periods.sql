DROP INDEX "eligibility"."ive_determination_removal_type_uq";--> statement-breakpoint
ALTER TABLE "eligibility"."ive_determination" ADD COLUMN "period_no" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "eligibility"."ive_determination" ADD COLUMN "period_start" date;--> statement-breakpoint
ALTER TABLE "eligibility"."ive_determination" ADD COLUMN "period_end" date;--> statement-breakpoint
CREATE UNIQUE INDEX "ive_determination_removal_period_uq" ON "eligibility"."ive_determination" USING btree ("removal_episode_id","type","period_no");