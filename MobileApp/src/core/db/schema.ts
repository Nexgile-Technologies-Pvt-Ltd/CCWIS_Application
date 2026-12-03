import type { Database } from './driver';

/**
 * The local data model (Spec, tech §4.3; Project Documentation §10.1). Payload columns hold the
 * API's own JSON, so a server field added later needs no device migration. Migrations run in
 * order, each in one transaction, and never drop unsynced rows (MA4 e "Upgrade safety").
 */
export interface Migration {
  /** Unique and never reused: `core-001`, `media-001`, ... Each feature owns its prefix. */
  readonly id: string;
  readonly name: string;
  readonly sql: string;
}

export const MIGRATIONS: readonly Migration[] = [
  {
    id: 'core-001',
    name: 'initial local data model',
    sql: `
CREATE TABLE meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE ref_data (
  key TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  values_json TEXT NOT NULL,
  fetched_at TEXT NOT NULL
);

-- Briefcase cases, CPS and service ("case" in tech §4.3).
CREATE TABLE case_record (
  kind TEXT NOT NULL CHECK (kind IN ('cps', 'service')),
  id TEXT NOT NULL,
  version INTEGER NOT NULL,
  case_number TEXT NOT NULL,
  label TEXT NOT NULL,
  status TEXT NOT NULL,
  search_text TEXT NOT NULL,
  payload TEXT NOT NULL,
  refreshed_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  added_by_worker INTEGER NOT NULL DEFAULT 0,
  removal_pending TEXT,
  PRIMARY KEY (kind, id)
);

CREATE TABLE person (
  id TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  search_text TEXT NOT NULL
);

CREATE TABLE case_person (
  case_kind TEXT NOT NULL,
  case_id TEXT NOT NULL,
  person_id TEXT NOT NULL,
  roles TEXT NOT NULL,
  PRIMARY KEY (case_kind, case_id, person_id)
);

-- Notes from draft to synced. id is made on the device (UUIDv7) or is the server's.
CREATE TABLE contact (
  id TEXT PRIMARY KEY,
  case_kind TEXT NOT NULL,
  case_id TEXT NOT NULL,
  origin TEXT NOT NULL CHECK (origin IN ('device', 'server')),
  state TEXT NOT NULL CHECK (state IN ('draft', 'queued', 'sending', 'synced', 'attention')),
  draft TEXT,
  -- The CCWIS note as the worker opened it for a correction: the base of a field-by-field merge.
  base TEXT,
  server TEXT,
  version INTEGER,
  contact_number TEXT,
  occurred_at TEXT,
  captured_at TEXT,
  captured_device_at TEXT,
  submitted_at TEXT,
  synced_at TEXT,
  updated_at TEXT NOT NULL,
  errors TEXT
);
CREATE INDEX contact_case ON contact (case_kind, case_id);

CREATE TABLE assessment (
  id TEXT PRIMARY KEY,
  case_kind TEXT NOT NULL,
  case_id TEXT NOT NULL,
  form_key TEXT NOT NULL,
  form_version INTEGER NOT NULL,
  label TEXT NOT NULL,
  state TEXT NOT NULL,
  answers TEXT NOT NULL,
  server_version INTEGER,
  updated_at TEXT NOT NULL,
  submitted_at TEXT,
  errors TEXT
);

CREATE TABLE form_definition (
  key TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  definition TEXT NOT NULL,
  fetched_at TEXT NOT NULL
);

CREATE TABLE approval_item (
  id TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  kind TEXT NOT NULL,
  urgent INTEGER NOT NULL,
  submitted_at TEXT NOT NULL,
  payload TEXT NOT NULL
);

CREATE TABLE notification (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  read INTEGER NOT NULL DEFAULT 0,
  payload TEXT NOT NULL
);

CREATE TABLE body_diagram (
  id TEXT PRIMARY KEY,
  contact_id TEXT NOT NULL,
  case_kind TEXT NOT NULL,
  case_id TEXT NOT NULL,
  child_person_id TEXT NOT NULL,
  state TEXT NOT NULL,
  no_visible_injuries INTEGER NOT NULL DEFAULT 0,
  version INTEGER,
  previous_id TEXT,
  rendered_attachment_id TEXT,
  captured_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE body_marker (
  id TEXT PRIMARY KEY,
  diagram_id TEXT NOT NULL,
  ordinal INTEGER NOT NULL,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX body_marker_diagram ON body_marker (diagram_id);

-- Photos, video, audio and scans in the encrypted vault (MOB-ATT-01, MOB-ATT-04).
CREATE TABLE attachment (
  id TEXT PRIMARY KEY,
  case_kind TEXT NOT NULL,
  case_id TEXT NOT NULL,
  owner_type TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('photo', 'video', 'audio', 'scan', 'file', 'pdf')),
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  vault_path TEXT NOT NULL,
  wrapped_key TEXT NOT NULL,
  preview_path TEXT,
  document_id TEXT,
  upload_url TEXT,
  upload_expires_at TEXT,
  state TEXT NOT NULL,
  hold_for_bandwidth INTEGER NOT NULL DEFAULT 0,
  captured_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX attachment_owner ON attachment (owner_type, owner_id);

CREATE TABLE annotation (
  id TEXT PRIMARY KEY,
  attachment_id TEXT NOT NULL,
  shapes TEXT NOT NULL,
  label TEXT,
  comment TEXT,
  version INTEGER,
  updated_at TEXT NOT NULL
);

CREATE TABLE safety_check (
  id TEXT PRIMARY KEY,
  case_kind TEXT,
  case_id TEXT,
  checked_in_at TEXT NOT NULL,
  expected_end_at TEXT NOT NULL,
  checked_out_at TEXT,
  state TEXT NOT NULL,
  location_consent INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE location_point (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  activity_id TEXT NOT NULL,
  time TEXT NOT NULL,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  accuracy REAL,
  sent INTEGER NOT NULL DEFAULT 0
);

-- Commands waiting to send (Spec, tech §6.2 and §6.5).
CREATE TABLE outbox (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  command_id TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  case_kind TEXT,
  case_id TEXT,
  record_id TEXT,
  depends_on TEXT NOT NULL DEFAULT '[]',
  base_version INTEGER,
  priority INTEGER NOT NULL,
  payload TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  captured_at TEXT NOT NULL,
  clock_offset_ms INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('queued', 'sending', 'applied', 'attention', 'superseded')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT,
  last_error TEXT,
  reason TEXT,
  result TEXT,
  correlation_id TEXT,
  media INTEGER NOT NULL DEFAULT 0,
  send_now INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX outbox_state ON outbox (state, priority, seq);
CREATE INDEX outbox_case ON outbox (case_kind, case_id, seq);

CREATE TABLE conflict (
  id TEXT PRIMARY KEY,
  command_id TEXT NOT NULL,
  record_type TEXT NOT NULL,
  record_id TEXT NOT NULL,
  base TEXT,
  local TEXT NOT NULL,
  server TEXT NOT NULL,
  fields TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('open', 'resolved')),
  resolution TEXT,
  created_at TEXT NOT NULL,
  resolved_at TEXT
);

-- Record views, interface actions and sync events made offline (TA652, MOB-SUM-06).
CREATE TABLE local_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  at TEXT NOT NULL,
  detail TEXT
);
`,
  },
];

/**
 * Applies every migration not yet recorded, in list order, each in one transaction. Migrations are
 * named, not numbered, so features built in parallel never collide (core first, then features).
 */
export async function migrate(db: Database, migrations: readonly Migration[] = MIGRATIONS): Promise<string[]> {
  await db.exec('CREATE TABLE IF NOT EXISTS schema_migration (id TEXT PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)');
  const done = new Set((await db.all<{ id: string }>('SELECT id FROM schema_migration')).map((r) => r.id));
  const applied: string[] = [];
  const seen = new Set<string>();
  for (const m of migrations) {
    if (seen.has(m.id)) throw new Error(`Duplicate migration id ${m.id}`);
    seen.add(m.id);
    if (done.has(m.id)) continue;
    await db.transaction(async (tx) => {
      await tx.exec(m.sql);
      await tx.run('INSERT INTO schema_migration (id, name, applied_at) VALUES (?, ?, ?)', [m.id, m.name, new Date().toISOString()]);
    });
    applied.push(m.id);
  }
  return applied;
}
