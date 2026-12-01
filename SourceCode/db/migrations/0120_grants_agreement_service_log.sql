-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): service agreement and service log (increment 93).
GRANT SELECT, INSERT, UPDATE ON casework.service_agreement TO ccwis_app;--> statement-breakpoint
ALTER TABLE casework.service_agreement FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON casework.service_log TO ccwis_app;--> statement-breakpoint
ALTER TABLE casework.service_log FORCE ROW LEVEL SECURITY;
