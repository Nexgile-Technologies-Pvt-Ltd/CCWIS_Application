ALTER TABLE "casework"."service_plan" ADD COLUMN "series_id" uuid;--> statement-breakpoint
ALTER TABLE "casework"."service_plan" ADD COLUMN "restricted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "service_plan_series_idx" ON "casework"."service_plan" USING btree ("case_id","series_id");--> statement-breakpoint
-- Increment 236 (reviewed, hand-written below this line; spec part B, B12; gap part A row 236,
-- Q-A12 default "several plans per case, each with versions").
-- Needs a second human review (engineering-standard §10.1: migrations).
--
-- Numbered 0195 after 235's 0194; the journal `when` is later than every existing entry. drizzle-kit
-- was run with the colliding snapshots 0182, 0186 and 0187 moved aside (put back afterwards), so it
-- generated only this increment's lines.
--
-- casework.service_plan gains `series_id` (the plan a version belongs to) and `restricted` (the
-- Version generation filters' Restricted / UnRestricted). No new table: service_plan keeps its
-- tenant isolation policy, forced RLS, grants and row audit, which cover the new columns. Neither is
-- masked (an id and a flag).
--
-- Before 236 a case held one plan, its versions keyed by the case. Those versions join one plan whose
-- series id is the case id; a plan added from 236 on has a series id of its own (its first version's id).
UPDATE casework.service_plan SET series_id = case_id WHERE series_id IS NULL;
