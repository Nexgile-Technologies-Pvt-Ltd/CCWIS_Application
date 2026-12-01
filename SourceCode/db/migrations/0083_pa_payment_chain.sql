ALTER TABLE "finance"."pa_payment" ADD COLUMN "levels" text[] DEFAULT ARRAY['fiscal']::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "finance"."pa_payment" ADD COLUMN "approved_levels" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "finance"."pa_payment" ADD COLUMN "approvals" jsonb DEFAULT '[]'::jsonb NOT NULL;