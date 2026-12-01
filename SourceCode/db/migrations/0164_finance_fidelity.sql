ALTER TABLE "finance"."ancillary_adjustment" ADD COLUMN "service_from" date;--> statement-breakpoint
ALTER TABLE "finance"."ancillary_adjustment" ADD COLUMN "service_to" date;--> statement-breakpoint
ALTER TABLE "finance"."pa_payment" ADD COLUMN "payment_method" text;--> statement-breakpoint
ALTER TABLE "finance"."pa_payment" ADD COLUMN "store_receipt_id" text;--> statement-breakpoint
ALTER TABLE "finance"."pa_payment" ADD COLUMN "reportable_1099" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "finance"."pa_payment" ADD COLUMN "type_1099" text;--> statement-breakpoint
ALTER TABLE "finance"."purchase_authorization" ADD COLUMN "start_on" date;--> statement-breakpoint
ALTER TABLE "finance"."purchase_authorization" ADD COLUMN "end_on" date;--> statement-breakpoint
ALTER TABLE "finance"."purchase_authorization" ADD COLUMN "justification" text;--> statement-breakpoint
ALTER TABLE "finance"."purchase_authorization" ADD COLUMN "vendor_id" uuid;--> statement-breakpoint
ALTER TABLE "finance"."purchase_authorization" ADD COLUMN "fiscal_category" text;--> statement-breakpoint
ALTER TABLE "finance"."receivable_transaction" ADD COLUMN "reverses_id" uuid;--> statement-breakpoint
ALTER TABLE "finance"."purchase_authorization" ADD CONSTRAINT "purchase_authorization_vendor_id_vendor_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "finance"."vendor"("id") ON DELETE no action ON UPDATE no action;