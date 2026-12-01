ALTER TABLE "casework"."case_contact" ADD COLUMN "contact_number" text;--> statement-breakpoint
ALTER TABLE "casework"."case_contact" ADD COLUMN "travel_minutes" integer;--> statement-breakpoint
ALTER TABLE "casework"."case_contact" ADD COLUMN "other_persons" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "casework"."case_contact" ADD COLUMN "source" text DEFAULT 'service-case' NOT NULL;--> statement-breakpoint
ALTER TABLE "casework"."case_contact" ADD COLUMN "notes_rich" jsonb;--> statement-breakpoint
ALTER TABLE "casework"."case_contact" ADD COLUMN "pinned_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "casework"."case_contact" ADD COLUMN "pinned_by" uuid;--> statement-breakpoint
ALTER TABLE "investigation"."contact" ADD COLUMN "contact_number" text;--> statement-breakpoint
ALTER TABLE "investigation"."contact" ADD COLUMN "travel_minutes" integer;--> statement-breakpoint
ALTER TABLE "investigation"."contact" ADD COLUMN "other_persons" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "investigation"."contact" ADD COLUMN "source" text DEFAULT 'cps' NOT NULL;--> statement-breakpoint
ALTER TABLE "investigation"."contact" ADD COLUMN "notes_rich" jsonb;--> statement-breakpoint
ALTER TABLE "investigation"."contact" ADD COLUMN "pinned_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "investigation"."contact" ADD COLUMN "pinned_by" uuid;