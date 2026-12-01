-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): assistance suspensions.
GRANT SELECT, INSERT, UPDATE ON finance.assistance_suspension TO ccwis_app;--> statement-breakpoint
ALTER TABLE finance.assistance_suspension FORCE ROW LEVEL SECURITY;
