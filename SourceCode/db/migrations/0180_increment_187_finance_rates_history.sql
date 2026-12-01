ALTER TABLE "finance"."receivable" ADD COLUMN "notes" text;--> statement-breakpoint
ALTER TABLE "finance"."vendor" ADD COLUMN "categories" text[] DEFAULT ARRAY[]::text[] NOT NULL;