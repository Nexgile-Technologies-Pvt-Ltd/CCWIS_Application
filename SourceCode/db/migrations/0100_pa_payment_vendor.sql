ALTER TABLE "finance"."pa_payment" ADD COLUMN "vendor_id" uuid;--> statement-breakpoint
-- Reviewed: the vendor foreign key, declared here because the schema files would import each other.
ALTER TABLE "finance"."pa_payment" ADD CONSTRAINT "pa_payment_vendor_id_vendor_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "finance"."vendor"("id") ON DELETE no action ON UPDATE no action;
