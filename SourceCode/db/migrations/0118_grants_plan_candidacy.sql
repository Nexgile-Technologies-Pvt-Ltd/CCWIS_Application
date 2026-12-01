-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): per-child candidacy (increment 92).
GRANT SELECT, INSERT, UPDATE ON casework.plan_candidacy TO ccwis_app;--> statement-breakpoint
ALTER TABLE casework.plan_candidacy FORCE ROW LEVEL SECURITY;
