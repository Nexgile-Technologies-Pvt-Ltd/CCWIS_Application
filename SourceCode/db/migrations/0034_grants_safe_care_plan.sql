-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): plans of safe care.
GRANT SELECT, INSERT, UPDATE ON casework.safe_care_plan TO ccwis_app;--> statement-breakpoint
ALTER TABLE casework.safe_care_plan FORCE ROW LEVEL SECURITY;
