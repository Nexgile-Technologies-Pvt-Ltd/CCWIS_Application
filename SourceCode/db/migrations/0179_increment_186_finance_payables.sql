ALTER TABLE "finance"."ancillary_adjustment" ADD COLUMN "payment_number" text;--> statement-breakpoint
ALTER TABLE "finance"."ancillary_adjustment" ADD COLUMN "paid_on" date;--> statement-breakpoint
ALTER TABLE "finance"."ancillary_adjustment" ADD COLUMN "manual" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "finance"."ancillary_adjustment" ADD COLUMN "service_structure" text;--> statement-breakpoint
ALTER TABLE "finance"."ancillary_adjustment" ADD COLUMN "reportable_1099" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "finance"."ancillary_adjustment" ADD COLUMN "type_1099" text;--> statement-breakpoint
ALTER TABLE "finance"."ancillary_payment" ADD COLUMN "payment_number" text;--> statement-breakpoint
ALTER TABLE "finance"."ancillary_payment" ADD COLUMN "offset_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "finance"."ancillary_payment" ADD COLUMN "check_status" text;--> statement-breakpoint
ALTER TABLE "finance"."ancillary_payment" ADD COLUMN "paid_on" date;--> statement-breakpoint
ALTER TABLE "finance"."payment" ADD COLUMN "payment_number" text;--> statement-breakpoint
ALTER TABLE "finance"."payment" ADD COLUMN "detail_number" text;--> statement-breakpoint
ALTER TABLE "finance"."payment" ADD COLUMN "offset_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "finance"."payment" ADD COLUMN "check_status" text;--> statement-breakpoint
ALTER TABLE "finance"."payment_run" ADD COLUMN "paid_on" date;--> statement-breakpoint
ALTER TABLE "finance"."pa_payment" ADD COLUMN "payment_number" text;--> statement-breakpoint
ALTER TABLE "finance"."pa_payment" ADD COLUMN "check_status" text;--> statement-breakpoint
ALTER TABLE "finance"."pa_payment" ADD COLUMN "paid_on" date;--> statement-breakpoint
ALTER TABLE "finance"."purchase_authorization" ADD COLUMN "service_log_id" uuid;--> statement-breakpoint
ALTER TABLE "finance"."vendor" ADD COLUMN "reportable_1099" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "finance"."vendor" ADD COLUMN "type_1099" text DEFAULT 'not-applicable' NOT NULL;