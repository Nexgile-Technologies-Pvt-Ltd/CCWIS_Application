import type { Sql } from '../driver';
import type { CaseKind } from '../../api/types';

/**
 * Captured files in the encrypted vault (MOB-ATT-01..08). Life of a file (Spec, tech §6.6):
 * captured → attaching (file.attach queued) → upload (URL held) → uploaded → completing
 * (file.complete queued) → complete; or attention (hash mismatch, refused).
 */
export type AttachmentState = 'captured' | 'attaching' | 'upload' | 'uploaded' | 'completing' | 'complete' | 'attention';
export type AttachmentKind = 'photo' | 'video' | 'audio' | 'scan' | 'file' | 'pdf';

export interface Attachment {
  id: string;
  caseKind: CaseKind;
  caseId: string;
  ownerType: string;
  ownerId: string;
  kind: AttachmentKind;
  category: string;
  title: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
  vaultPath: string;
  wrappedKey: string;
  previewPath: string | null;
  documentId: string | null;
  uploadUrl: string | null;
  uploadExpiresAt: string | null;
  state: AttachmentState;
  holdForBandwidth: boolean;
  capturedAt: string;
  updatedAt: string;
}

interface Row {
  id: string;
  case_kind: CaseKind;
  case_id: string;
  owner_type: string;
  owner_id: string;
  kind: AttachmentKind;
  category: string;
  title: string;
  file_name: string;
  content_type: string;
  size_bytes: number;
  sha256: string;
  vault_path: string;
  wrapped_key: string;
  preview_path: string | null;
  document_id: string | null;
  upload_url: string | null;
  upload_expires_at: string | null;
  state: AttachmentState;
  hold_for_bandwidth: number;
  captured_at: string;
  updated_at: string;
}

const toAttachment = (r: Row): Attachment => ({
  id: r.id,
  caseKind: r.case_kind,
  caseId: r.case_id,
  ownerType: r.owner_type,
  ownerId: r.owner_id,
  kind: r.kind,
  category: r.category,
  title: r.title,
  fileName: r.file_name,
  contentType: r.content_type,
  sizeBytes: r.size_bytes,
  sha256: r.sha256,
  vaultPath: r.vault_path,
  wrappedKey: r.wrapped_key,
  previewPath: r.preview_path,
  documentId: r.document_id,
  uploadUrl: r.upload_url,
  uploadExpiresAt: r.upload_expires_at,
  state: r.state,
  holdForBandwidth: r.hold_for_bandwidth === 1,
  capturedAt: r.captured_at,
  updatedAt: r.updated_at,
});

export async function insertAttachment(db: Sql, a: Attachment): Promise<void> {
  await db.run(
    `INSERT INTO attachment (id, case_kind, case_id, owner_type, owner_id, kind, category, title, file_name, content_type, size_bytes,
       sha256, vault_path, wrapped_key, preview_path, document_id, upload_url, upload_expires_at, state, hold_for_bandwidth, captured_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      a.id, a.caseKind, a.caseId, a.ownerType, a.ownerId, a.kind, a.category, a.title, a.fileName, a.contentType, a.sizeBytes,
      a.sha256, a.vaultPath, a.wrappedKey, a.previewPath, a.documentId, a.uploadUrl, a.uploadExpiresAt, a.state,
      a.holdForBandwidth ? 1 : 0, a.capturedAt, a.updatedAt,
    ],
  );
}

export async function getAttachment(db: Sql, id: string): Promise<Attachment | null> {
  const r = await db.get<Row>('SELECT * FROM attachment WHERE id = ?', [id]);
  return r ? toAttachment(r) : null;
}

export async function listAttachments(db: Sql, ownerType: string, ownerId: string): Promise<Attachment[]> {
  const rows = await db.all<Row>('SELECT * FROM attachment WHERE owner_type = ? AND owner_id = ? ORDER BY captured_at', [ownerType, ownerId]);
  return rows.map(toAttachment);
}

export async function listAttachmentsInState(db: Sql, states: readonly AttachmentState[]): Promise<Attachment[]> {
  const rows = await db.all<Row>(`SELECT * FROM attachment WHERE state IN (${states.map(() => '?').join(',')}) ORDER BY captured_at`, states);
  return rows.map(toAttachment);
}

export async function updateAttachment(
  db: Sql,
  id: string,
  patch: Partial<Pick<Attachment, 'state' | 'documentId' | 'uploadUrl' | 'uploadExpiresAt' | 'title' | 'category' | 'holdForBandwidth'>>,
  now: string,
): Promise<void> {
  const cols: string[] = [];
  const vals: (string | number | null)[] = [];
  const map: Record<string, string> = {
    state: 'state',
    documentId: 'document_id',
    uploadUrl: 'upload_url',
    uploadExpiresAt: 'upload_expires_at',
    title: 'title',
    category: 'category',
    holdForBandwidth: 'hold_for_bandwidth',
  };
  for (const [k, v] of Object.entries(patch)) {
    const col = map[k];
    if (!col) continue;
    cols.push(`${col} = ?`);
    vals.push(typeof v === 'boolean' ? (v ? 1 : 0) : (v as string | number | null));
  }
  if (!cols.length) return;
  await db.run(`UPDATE attachment SET ${cols.join(', ')}, updated_at = ? WHERE id = ?`, [...vals, now, id]);
}

export async function totalVaultBytes(db: Sql): Promise<number> {
  const r = await db.get<{ n: number | null }>('SELECT SUM(size_bytes) AS n FROM attachment');
  return Number(r?.n ?? 0);
}
