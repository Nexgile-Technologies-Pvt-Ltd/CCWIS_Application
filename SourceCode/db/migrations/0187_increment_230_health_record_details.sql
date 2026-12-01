ALTER TABLE "person"."health_record" ADD COLUMN "details" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
-- Increment 230 (reviewed, hand-written below this line; OOH-D-46, Q-9): structured details of a
-- health record by kind, `{ "hospitalization": { … } }` for a hospital stay (shape in
-- docs/briefs/increment-230.md), `{}` otherwise. The ADD COLUMN with a constant default is a
-- metadata-only change in PostgreSQL 11+ (no table rewrite); existing rows read as `{}`. The table
-- keeps its tenant isolation policy, forced RLS and grants, and its row audit (audit.enable_row_audit,
-- increment 136), which capture the new column with the rest of the row. The check keeps the column
-- an object, so a value written outside the API cannot be a scalar or an array.
ALTER TABLE person.health_record DROP CONSTRAINT IF EXISTS health_record_details_object;--> statement-breakpoint
ALTER TABLE person.health_record ADD CONSTRAINT health_record_details_object
  CHECK (jsonb_typeof(details) = 'object');
