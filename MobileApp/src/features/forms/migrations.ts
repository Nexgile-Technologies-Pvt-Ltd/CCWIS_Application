import type { Migration } from '@/core/db/schema';

/**
 * Forms feature tables (Spec, tech §4.3 `assessment`; MOB-FORM-01, MOB-FORM-02, MOB-SIG-01, MOB-SIG-02).
 * Ids use the prefix "forms-" and are never reused. Columns are only added, never dropped, so an
 * upgrade keeps every unsynced row (MA4 e).
 */
export const FORMS_MIGRATIONS: readonly Migration[] = [
  {
    id: 'forms-001',
    name: 'assessment lifecycle columns and captured signatures',
    sql: `
-- The catalogue template the assessment was started from (CPS body "type", service body "template").
ALTER TABLE assessment ADD COLUMN template TEXT;
-- 'device' until CCWIS holds it (its create accepts the device-made id, C16), then 'server'.
ALTER TABLE assessment ADD COLUMN origin TEXT NOT NULL DEFAULT 'device';
-- CCWIS status: draft, submitted, returned, approved, completed (assessment-lifecycle.ts:17).
ALTER TABLE assessment ADD COLUMN server_status TEXT;
-- The answers as CCWIS last held them, so an unchanged assessment is sent without a save.
ALTER TABLE assessment ADD COLUMN base_answers TEXT;
ALTER TABLE assessment ADD COLUMN child_person_id TEXT;
ALTER TABLE assessment ADD COLUMN supervisor_id TEXT;
ALTER TABLE assessment ADD COLUMN result TEXT;
ALTER TABLE assessment ADD COLUMN decision_note TEXT;
ALTER TABLE assessment ADD COLUMN created_at TEXT;
ALTER TABLE assessment ADD COLUMN synced_at TEXT;
CREATE INDEX assessment_case ON assessment (case_kind, case_id);

-- In-person signatures captured on the device (esign SignInput), one per envelope signer.
CREATE TABLE signature_capture (
  signer_id TEXT PRIMARY KEY,
  envelope_id TEXT NOT NULL,
  case_kind TEXT NOT NULL,
  case_id TEXT NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('typed', 'drawn')),
  typed_name TEXT NOT NULL,
  drawn_image TEXT,
  identity_check TEXT NOT NULL,
  attested INTEGER NOT NULL,
  -- The document hash the envelope was made for, as the device saw it when the signer signed.
  document_sha256 TEXT NOT NULL,
  command_id TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('queued', 'synced', 'attention')),
  captured_at TEXT NOT NULL,
  synced_at TEXT,
  updated_at TEXT NOT NULL,
  errors TEXT
);
CREATE INDEX signature_capture_envelope ON signature_capture (envelope_id);
`,
  },
];
