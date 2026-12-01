-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): person merge (increment 158, F5).
-- The application role reads and writes merges (soft delete only, no DELETE); FORCE so the tenant
-- policy applies to the owner too; row capture into the audit trail (increment 136).
GRANT SELECT, INSERT, UPDATE ON person.person_merge TO ccwis_app;--> statement-breakpoint
ALTER TABLE person.person_merge FORCE ROW LEVEL SECURITY;--> statement-breakpoint
SELECT audit.enable_row_audit('person.person_merge'::regclass);
