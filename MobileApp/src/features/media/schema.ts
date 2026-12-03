import type { Migration } from '@/core/db/schema';

/**
 * Media's own table beside the core `attachment` and `annotation` tables (Project Documentation
 * §10.1). It keeps what the core rows have no column for: the encrypted preview's key (MOB-ATT-08),
 * capture facts, the worker's "send now" choice, upload retries (MOB-ATT-06), CCWIS's hash after
 * completion (MOB-ATT-04), the last refusal, and the annotation's sync state (MOB-ATT-07).
 */
export const MEDIA_MIGRATIONS: readonly Migration[] = [
  {
    id: 'media-001',
    name: 'media file facts, upload retries and annotation sync state',
    sql: `
CREATE TABLE media_file (
  attachment_id TEXT PRIMARY KEY,
  -- The compressed preview, sealed in the vault with its own key (preview_path in attachment).
  preview_wrapped_key TEXT,
  width INTEGER,
  height INTEGER,
  duration_ms INTEGER,
  page_count INTEGER,
  -- The type the file had before conversion (for example image/heic), MOB-ATT-03.
  converted_from TEXT,
  index_fields TEXT,
  send_now INTEGER NOT NULL DEFAULT 0,
  upload_attempts INTEGER NOT NULL DEFAULT 0,
  next_upload_at TEXT,
  server_sha256 TEXT,
  last_error TEXT,
  annotation_error TEXT,
  annotation_state TEXT NOT NULL DEFAULT 'none'
    CHECK (annotation_state IN ('none', 'pending', 'queued', 'synced', 'attention'))
);
CREATE INDEX media_attachment_state ON attachment (state);
CREATE INDEX media_annotation_attachment ON annotation (attachment_id);
`,
  },
];
