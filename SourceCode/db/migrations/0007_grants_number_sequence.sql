-- Reviewed custom migration: number counters belong to the workflow module (schema ownership,
-- engineering-standard §1), so the intake copy created in 0005 is dropped (it held only counters).
GRANT SELECT, INSERT, UPDATE ON workflow.number_sequence TO ccwis_app;--> statement-breakpoint
ALTER TABLE workflow.number_sequence FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE IF EXISTS intake.number_sequence;
