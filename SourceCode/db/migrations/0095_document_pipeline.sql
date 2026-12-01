ALTER TABLE "documents"."document" ADD COLUMN "completed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "documents"."document" ADD COLUMN "scan_engine" text;--> statement-breakpoint
ALTER TABLE "documents"."document" ADD COLUMN "scanned_at" timestamp with time zone;