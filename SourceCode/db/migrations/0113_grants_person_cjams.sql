-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): worker safety and program assignments (increment 88).
GRANT SELECT, INSERT, UPDATE ON person.worker_safety TO ccwis_app;--> statement-breakpoint
ALTER TABLE person.worker_safety FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON person.program_assignment TO ccwis_app;--> statement-breakpoint
ALTER TABLE person.program_assignment FORCE ROW LEVEL SECURITY;
