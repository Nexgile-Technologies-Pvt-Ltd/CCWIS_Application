-- Reviewed custom migration (engineering-standard §6.3; ADR-0002, ADR-0007; DM8): increment 133 (F1).
-- org_level: the application role reads and writes it (soft delete only, as for org_unit); FORCE so
-- the policy applies to the owner too. The platform schema's default privileges already grant
-- SELECT, INSERT, UPDATE; the grant is repeated so this file stands alone.
GRANT SELECT, INSERT, UPDATE ON platform.org_level TO ccwis_app;--> statement-breakpoint
ALTER TABLE platform.org_level FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- The team each existing record belongs to: the assigned worker's home unit (the intake screener's
-- for a report). Records whose worker has no home unit stay empty until their next assignment.
UPDATE investigation.investigation i
   SET org_unit_id = u.home_org_unit_id
  FROM authz.app_user u
 WHERE u.id = i.worker_id AND i.org_unit_id IS NULL AND u.home_org_unit_id IS NOT NULL;--> statement-breakpoint
UPDATE casework.service_case c
   SET org_unit_id = u.home_org_unit_id
  FROM authz.app_user u
 WHERE u.id = c.family_worker_id AND c.org_unit_id IS NULL AND u.home_org_unit_id IS NOT NULL;--> statement-breakpoint
UPDATE intake.report r
   SET org_unit_id = u.home_org_unit_id
  FROM authz.app_user u
 WHERE u.id = r.screener_id AND r.org_unit_id IS NULL AND u.home_org_unit_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS investigation_org_unit_idx ON investigation.investigation (org_unit_id);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS service_case_org_unit_idx ON casework.service_case (org_unit_id);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS report_org_unit_idx ON intake.report (org_unit_id);
