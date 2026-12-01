-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): person profile sections.
-- ccwis_app reads and writes, never deletes (soft delete); RLS is forced on every table.
GRANT SELECT, INSERT, UPDATE ON person.person_name, person.person_identifier, person.person_address,
  person.contact_method, person.education_record, person.health_record, person.income_record TO ccwis_app;--> statement-breakpoint
ALTER TABLE person.person_name FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE person.person_identifier FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE person.person_address FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE person.contact_method FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE person.education_record FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE person.health_record FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE person.income_record FORCE ROW LEVEL SECURITY;
