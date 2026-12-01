DROP INDEX "audit"."row_change_unsealed_idx";--> statement-breakpoint
CREATE INDEX "audit_event_unsealed_idx" ON "audit"."audit_event" USING btree ("agency_id","seq") WHERE hash is null;--> statement-breakpoint
CREATE INDEX "audit_event_sealed_idx" ON "audit"."audit_event" USING btree ("agency_id","seq") WHERE hash is not null;--> statement-breakpoint
CREATE INDEX "row_change_sealed_idx" ON "audit"."row_change" USING btree ("agency_id","seq") WHERE hash is not null;--> statement-breakpoint
CREATE INDEX "row_change_unsealed_idx" ON "audit"."row_change" USING btree ("agency_id","seq") WHERE hash is null;