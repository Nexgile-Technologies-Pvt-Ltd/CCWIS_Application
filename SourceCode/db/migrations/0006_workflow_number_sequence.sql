CREATE TABLE "workflow"."number_sequence" (
	"agency_id" uuid NOT NULL,
	"name" text NOT NULL,
	"next_value" bigint DEFAULT 1 NOT NULL,
	CONSTRAINT "number_sequence_agency_id_name_pk" PRIMARY KEY("agency_id","name")
);
--> statement-breakpoint
ALTER TABLE "workflow"."number_sequence" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workflow"."number_sequence" ADD CONSTRAINT "number_sequence_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "number_sequence_tenant_isolation" ON "workflow"."number_sequence" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);