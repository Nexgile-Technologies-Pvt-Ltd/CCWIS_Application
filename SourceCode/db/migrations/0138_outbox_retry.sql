ALTER TABLE "audit"."outbox_event" ADD COLUMN "attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "audit"."outbox_event" ADD COLUMN "next_attempt_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "audit"."outbox_event" ADD COLUMN "last_error" text;--> statement-breakpoint
ALTER TABLE "audit"."outbox_event" ADD COLUMN "dead_lettered_at" timestamp with time zone;