-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): permanency plans and reviews.
GRANT SELECT, INSERT, UPDATE ON casework.permanency_plan, casework.permanency_review TO ccwis_app;--> statement-breakpoint
ALTER TABLE casework.permanency_plan FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE casework.permanency_review FORCE ROW LEVEL SECURITY;
