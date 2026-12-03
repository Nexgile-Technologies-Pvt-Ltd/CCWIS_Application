import type { Sql } from '@/core/db/driver';
import * as attachments from '@/core/db/repos/attachments';
import type { Shape } from './annotations';

/** A refusal or failure kept for the worker (CCWIS's error body, or a device-side reason). */
export interface MediaError {
  code: string;
  message: string;
  details?: readonly unknown[];
  correlationId?: string;
  reason?: string | null;
}

/** Rows of media's own table (schema.ts) and the core `annotation` table. */
export interface MediaFile {
  attachmentId: string;
  previewWrappedKey: string | null;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  pageCount: number | null;
  convertedFrom: string | null;
  indexFields: Record<string, unknown> | null;
  sendNow: boolean;
  uploadAttempts: number;
  nextUploadAt: string | null;
  serverSha256: string | null;
  lastError: MediaError | null;
  annotationError: MediaError | null;
  annotationState: 'none' | 'pending' | 'queued' | 'synced' | 'attention';
}

interface Row {
  attachment_id: string;
  preview_wrapped_key: string | null;
  width: number | null;
  height: number | null;
  duration_ms: number | null;
  page_count: number | null;
  converted_from: string | null;
  index_fields: string | null;
  send_now: number;
  upload_attempts: number;
  next_upload_at: string | null;
  server_sha256: string | null;
  last_error: string | null;
  annotation_error: string | null;
  annotation_state: MediaFile['annotationState'];
}

const toFile = (r: Row): MediaFile => ({
  attachmentId: r.attachment_id,
  previewWrappedKey: r.preview_wrapped_key,
  width: r.width,
  height: r.height,
  durationMs: r.duration_ms,
  pageCount: r.page_count,
  convertedFrom: r.converted_from,
  indexFields: r.index_fields ? JSON.parse(r.index_fields) : null,
  sendNow: r.send_now === 1,
  uploadAttempts: r.upload_attempts,
  nextUploadAt: r.next_upload_at,
  serverSha256: r.server_sha256,
  lastError: r.last_error ? JSON.parse(r.last_error) : null,
  annotationError: r.annotation_error ? JSON.parse(r.annotation_error) : null,
  annotationState: r.annotation_state,
});

export async function insertMediaFile(
  db: Sql,
  f: Pick<MediaFile, 'attachmentId'> & Partial<Pick<MediaFile, 'previewWrappedKey' | 'width' | 'height' | 'durationMs' | 'pageCount' | 'convertedFrom'>>,
): Promise<void> {
  await db.run(
    `INSERT INTO media_file (attachment_id, preview_wrapped_key, width, height, duration_ms, page_count, converted_from) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [f.attachmentId, f.previewWrappedKey ?? null, f.width ?? null, f.height ?? null, f.durationMs ?? null, f.pageCount ?? null, f.convertedFrom ?? null],
  );
}

export async function getMediaFile(db: Sql, attachmentId: string): Promise<MediaFile | null> {
  const r = await db.get<Row>('SELECT * FROM media_file WHERE attachment_id = ?', [attachmentId]);
  return r ? toFile(r) : null;
}

/** The media row, created when an attachment came from a feature that stored it another way. */
export async function ensureMediaFile(db: Sql, attachmentId: string): Promise<MediaFile> {
  const f = await getMediaFile(db, attachmentId);
  if (f) return f;
  await insertMediaFile(db, { attachmentId });
  return (await getMediaFile(db, attachmentId))!;
}

type Patch = Partial<
  Pick<MediaFile, 'sendNow' | 'uploadAttempts' | 'nextUploadAt' | 'serverSha256' | 'lastError' | 'annotationError' | 'annotationState' | 'indexFields'>
>;

export async function updateMediaFile(db: Sql, attachmentId: string, patch: Patch): Promise<void> {
  await ensureMediaFile(db, attachmentId);
  const map: Record<keyof Patch, string> = {
    sendNow: 'send_now',
    uploadAttempts: 'upload_attempts',
    nextUploadAt: 'next_upload_at',
    serverSha256: 'server_sha256',
    lastError: 'last_error',
    annotationError: 'annotation_error',
    annotationState: 'annotation_state',
    indexFields: 'index_fields',
  };
  const cols: string[] = [];
  const vals: (string | number | null)[] = [];
  for (const [k, v] of Object.entries(patch) as [keyof Patch, unknown][]) {
    cols.push(`${map[k]} = ?`);
    if (typeof v === 'boolean') vals.push(v ? 1 : 0);
    else if (v !== null && typeof v === 'object') vals.push(JSON.stringify(v));
    else vals.push(v as string | number | null);
  }
  if (!cols.length) return;
  await db.run(`UPDATE media_file SET ${cols.join(', ')} WHERE attachment_id = ?`, [...vals, attachmentId]);
}

export async function deleteMediaRows(db: Sql, attachmentId: string): Promise<void> {
  await db.run('DELETE FROM annotation WHERE attachment_id = ?', [attachmentId]);
  await db.run('DELETE FROM media_file WHERE attachment_id = ?', [attachmentId]);
  await db.run('DELETE FROM attachment WHERE id = ?', [attachmentId]);
}

export async function setPreviewPath(db: Sql, attachmentId: string, previewPath: string | null): Promise<void> {
  await db.run('UPDATE attachment SET preview_path = ? WHERE id = ?', [previewPath, attachmentId]);
}

/** Attachments with an owner, newest last; the owner's screen lists these. */
export const listForOwner = attachments.listAttachments;

/** Every attachment of a case (all owners), for the case's media list. */
export async function listForCase(db: Sql, kind: string, caseId: string): Promise<attachments.Attachment[]> {
  const ids = await db.all<{ id: string }>('SELECT id FROM attachment WHERE case_kind = ? AND case_id = ? ORDER BY captured_at', [kind, caseId]);
  const out: attachments.Attachment[] = [];
  for (const { id } of ids) {
    const a = await attachments.getAttachment(db, id);
    if (a) out.push(a);
  }
  return out;
}

// ----- annotation (core table; MOB-ATT-07) --------------------------------------------------------

export interface Annotation {
  id: string;
  attachmentId: string;
  shapes: Shape[];
  label: string | null;
  comment: string | null;
  version: number | null;
  updatedAt: string;
}

interface AnnotationRow {
  id: string;
  attachment_id: string;
  shapes: string;
  label: string | null;
  comment: string | null;
  version: number | null;
  updated_at: string;
}

const toAnnotation = (r: AnnotationRow): Annotation => ({
  id: r.id,
  attachmentId: r.attachment_id,
  shapes: JSON.parse(r.shapes),
  label: r.label,
  comment: r.comment,
  version: r.version,
  updatedAt: r.updated_at,
});

/** One annotation per photo: its marks, label and comment, edited in place. */
export async function getAnnotationFor(db: Sql, attachmentId: string): Promise<Annotation | null> {
  const r = await db.get<AnnotationRow>('SELECT * FROM annotation WHERE attachment_id = ? ORDER BY updated_at DESC LIMIT 1', [attachmentId]);
  return r ? toAnnotation(r) : null;
}

export async function getAnnotation(db: Sql, id: string): Promise<Annotation | null> {
  const r = await db.get<AnnotationRow>('SELECT * FROM annotation WHERE id = ?', [id]);
  return r ? toAnnotation(r) : null;
}

export async function upsertAnnotation(db: Sql, a: Omit<Annotation, 'version'>): Promise<void> {
  await db.run(
    `INSERT INTO annotation (id, attachment_id, shapes, label, comment, version, updated_at) VALUES (?, ?, ?, ?, ?, NULL, ?)
     ON CONFLICT(id) DO UPDATE SET shapes = excluded.shapes, label = excluded.label, comment = excluded.comment, updated_at = excluded.updated_at`,
    [a.id, a.attachmentId, JSON.stringify(a.shapes), a.label, a.comment, a.updatedAt],
  );
}

export async function setAnnotationVersion(db: Sql, id: string, version: number): Promise<void> {
  await db.run('UPDATE annotation SET version = ? WHERE id = ?', [version, id]);
}
