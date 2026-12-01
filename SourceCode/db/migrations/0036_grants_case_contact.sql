-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): service case contacts.
-- UPDATE only for the author's edit window; never DELETE (later corrections are addenda).
GRANT SELECT, INSERT, UPDATE ON casework.case_contact TO ccwis_app;--> statement-breakpoint
ALTER TABLE casework.case_contact FORCE ROW LEVEL SECURITY;
