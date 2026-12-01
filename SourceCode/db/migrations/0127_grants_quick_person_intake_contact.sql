-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): quick persons and intake contacts (increment 98).
GRANT SELECT, INSERT, UPDATE ON intake.quick_person TO ccwis_app;--> statement-breakpoint
ALTER TABLE intake.quick_person FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON intake.intake_contact TO ccwis_app;--> statement-breakpoint
ALTER TABLE intake.intake_contact FORCE ROW LEVEL SECURITY;
