-- Relationships "breaking" (client, 2026-11-15; follows CW-ASMT-003). Hand-written data fix, no schema
-- change. Needs a second human review (engineering-standard §10.1: migrations).
--
-- Two people have one relationship. The intake and service case replace a pair when it is recorded
-- again, but the CPS case's "Record relationship" added a row each time, so a pair could hold several
-- live rows that contradict each other ("A parent of B" and "A child of B"). Since CW-ASMT-003 the
-- screens show the latest row of each pair, but the parent, sibling and caregiver rules read every
-- live row. The API now replaces the pair on the CPS case too; this soft-deletes the older live rows of
-- each pair, keeping the latest (the one the screens already show). Nothing is removed: the rows keep
-- their data with deleted_at set, and the row audit records the change.
UPDATE person.relationship r
SET deleted_at = now(), updated_at = now()
WHERE r.deleted_at IS NULL
  AND EXISTS (
    SELECT 1 FROM person.relationship n
    WHERE n.deleted_at IS NULL
      AND n.id <> r.id
      AND least(n.person_a_id, n.person_b_id) = least(r.person_a_id, r.person_b_id)
      AND greatest(n.person_a_id, n.person_b_id) = greatest(r.person_a_id, r.person_b_id)
      AND (n.created_at, n.id) > (r.created_at, r.id)
  );
