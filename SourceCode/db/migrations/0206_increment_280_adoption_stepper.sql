ALTER TABLE "casework"."adoption" ADD COLUMN "unknown_parent_person_id" uuid;--> statement-breakpoint
ALTER TABLE "casework"."adoption" ADD CONSTRAINT "adoption_unknown_parent_person_id_person_id_fk" FOREIGN KEY ("unknown_parent_person_id") REFERENCES "person"."person"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
-- Increment 280 (reviewed: generated with drizzle-kit, then trimmed by hand).
-- Needs a second human review (engineering-standard §10.1: migrations).
--
-- The adoption planning page (ADP1-33): when the TPR recommendation says the information for either
-- parent is unknown, the worker adds an "Unknown parent" person to the case, so that parent's
-- termination of parental rights can be recorded. The column keeps that person (one per adoption).
-- Nullable: existing adoptions keep null. No new table: casework.adoption keeps its tenant isolation
-- policy, grants and row audit, which cover the new column.
--
-- To generate, the colliding snapshots 0182-0195 were moved aside; drizzle-kit then emitted the 0191
-- transition_plan table and the 0195 service_plan columns again. Those statements were removed.
SELECT 1;
