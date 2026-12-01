-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): plan signatures and visitation plans (increment 95).
GRANT SELECT, INSERT, UPDATE ON casework.plan_signature TO ccwis_app;--> statement-breakpoint
ALTER TABLE casework.plan_signature FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON casework.visitation_plan TO ccwis_app;--> statement-breakpoint
ALTER TABLE casework.visitation_plan FORCE ROW LEVEL SECURITY;
