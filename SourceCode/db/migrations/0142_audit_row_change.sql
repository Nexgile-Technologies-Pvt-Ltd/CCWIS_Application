CREATE TABLE "audit"."row_change" (
	"id" uuid PRIMARY KEY NOT NULL,
	"seq" bigserial NOT NULL,
	"agency_id" uuid NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_id" uuid,
	"correlation_id" text,
	"table_name" text NOT NULL,
	"row_id" uuid NOT NULL,
	"action" text NOT NULL,
	"before" jsonb,
	"after" jsonb,
	"prev_hash" text,
	"hash" text
);
--> statement-breakpoint
ALTER TABLE "audit"."row_change" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "audit"."audit_event" ADD COLUMN "prev_hash" text;--> statement-breakpoint
ALTER TABLE "audit"."audit_event" ADD COLUMN "hash" text;--> statement-breakpoint
CREATE INDEX "row_change_row_idx" ON "audit"."row_change" USING btree ("table_name","row_id");--> statement-breakpoint
CREATE INDEX "row_change_unsealed_idx" ON "audit"."row_change" USING btree ("seq") WHERE hash is null;--> statement-breakpoint
CREATE POLICY "row_change_tenant_isolation" ON "audit"."row_change" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);