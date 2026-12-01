-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): accounts receivable.
GRANT SELECT, INSERT, UPDATE ON finance.receivable, finance.receivable_transaction TO ccwis_app;--> statement-breakpoint
ALTER TABLE finance.receivable FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE finance.receivable_transaction FORCE ROW LEVEL SECURITY;
