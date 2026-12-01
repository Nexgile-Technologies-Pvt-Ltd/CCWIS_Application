-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): QA case review cycles.
GRANT SELECT, INSERT, UPDATE ON reporting.qa_cycle, reporting.qa_review TO ccwis_app;--> statement-breakpoint
ALTER TABLE reporting.qa_cycle FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE reporting.qa_review FORCE ROW LEVEL SECURITY;
