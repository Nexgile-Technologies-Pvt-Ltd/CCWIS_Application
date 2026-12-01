-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): out-of-home placement plans.
-- (DELETE on placement_plan_signature is revoked again by 0048.)
GRANT SELECT, INSERT, UPDATE ON casework.placement_plan TO ccwis_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON casework.placement_plan_signature TO ccwis_app;--> statement-breakpoint
ALTER TABLE casework.placement_plan FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE casework.placement_plan_signature FORCE ROW LEVEL SECURITY;
