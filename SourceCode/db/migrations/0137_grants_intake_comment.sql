-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): intake comments (increment 126).
GRANT SELECT, INSERT, UPDATE ON intake.intake_comment TO ccwis_app;--> statement-breakpoint
ALTER TABLE intake.intake_comment FORCE ROW LEVEL SECURITY;
