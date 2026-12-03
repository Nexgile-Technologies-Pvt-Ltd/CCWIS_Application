import type { CaseKind, MobileSettings } from '@/core/api/types';
import type { MobileApi } from '@/core/api/client';
import { TransportError } from '@/core/api/client';
import type { Sql } from '@/core/db/driver';
import * as brief from '@/core/db/repos/briefcase';
import { nowIso } from '@/services/context';
import type { MediaContext } from './context';
import * as repo from './repo';

/**
 * Case documents kept on the device (MOB-BRF-03 "documents the worker selects") and person photos
 * (MOB-SUM-02, "photo where the person-photo category is permitted"). Both use CCWIS's existing
 * document routes online (API contract §13), like case search uses the search route:
 *
 *   GET /documents?subjectType=&subjectId=   documents.controller.ts:106 (categories the user may read)
 *   GET /documents/:id/download              documents.controller.ts:212 ({ url, expiresInSeconds };
 *                                            409 while the virus scan is pending)
 *
 * Bytes go from the presigned URL straight into the encrypted vault in memory; no plain copy is ever
 * written (MOB-SEC-01). They are checked against CCWIS's SHA-256 and the device's file limit
 * (mobile.settings maxFilesBytes). Kept files go when their case leaves the device (MOB-BRF-05).
 */

/** A document as CCWIS lists it (document-access.ts toView, plus `completed`). */
export interface CcwisDocument {
  id: string;
  title: string;
  categoryKey: string;
  subjectType: string;
  subjectId: string;
  contentType: string;
  scanStatus: string;
  sha256: string | null;
  createdAt: string;
  completed: boolean;
}

/** What the online calls need: the API client, a plain fetch for the presigned URL, and the settings. */
export interface OnlineDeps {
  api: Pick<MobileApi, 'request'>;
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  settings: () => MobileSettings;
  lowBandwidth?: () => boolean;
}

let online: OnlineDeps | null = null;

/** Bound by mediaFeature.onUnlocked with the session's API client and settings. */
export function bindDocuments(deps: OnlineDeps): () => void {
  online = deps;
  return () => {
    if (online === deps) online = null;
  };
}

export function boundDocuments(): OnlineDeps | null {
  return online;
}

export type DocumentErrorCode = 'OFFLINE' | 'SCAN_PENDING' | 'FORBIDDEN' | 'NOT_FOUND' | 'NO_ROOM' | 'HASH_MISMATCH' | 'DOWNLOAD_FAILED';

export class DocumentError extends Error {
  constructor(
    readonly code: DocumentErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'DocumentError';
  }
}

const MESSAGES: Record<DocumentErrorCode, string> = {
  OFFLINE: 'CCWIS is not reachable. Try again when you are online.',
  SCAN_PENDING: 'This document is still being checked for viruses. Try again shortly.',
  FORBIDDEN: 'You do not have access to this document.',
  NOT_FOUND: 'This document is no longer in CCWIS.',
  NO_ROOM: 'There is not enough room for files on this device. Remove kept documents you no longer need.',
  HASH_MISMATCH: 'The downloaded file differs from the one in CCWIS. Try again.',
  DOWNLOAD_FAILED: 'The document could not be downloaded. Try again.',
};

const fail = (code: DocumentErrorCode, message?: string) => new DocumentError(code, message ?? MESSAGES[code]);

/** The document subject of a case (CCWIS DOCUMENT_SUBJECTS). */
export function caseSubject(kind: CaseKind, caseId: string): { subjectType: string; subjectId: string } {
  return { subjectType: kind === 'cps' ? 'investigation.case' : 'casework.service-case', subjectId: caseId };
}

function fromTransport(e: unknown): DocumentError {
  if (e instanceof DocumentError) return e;
  if (e instanceof TransportError) {
    if (e.unreachable || e.status === 401) return fail('OFFLINE');
    if (e.status === 409) return fail('SCAN_PENDING', e.body?.message ?? undefined);
    if (e.status === 403) return fail('FORBIDDEN', e.body?.message ?? undefined);
    if (e.status === 404) return fail('NOT_FOUND');
  }
  return fail('DOWNLOAD_FAILED');
}

const asString = (v: unknown) => (typeof v === 'string' ? v : null);

function parseDocument(v: unknown): CcwisDocument | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const id = asString(o['id']);
  if (!id) return null;
  return {
    id,
    title: asString(o['title']) ?? 'Document',
    categoryKey: asString(o['categoryKey']) ?? '',
    subjectType: asString(o['subjectType']) ?? '',
    subjectId: asString(o['subjectId']) ?? '',
    contentType: asString(o['contentType']) ?? 'application/octet-stream',
    scanStatus: asString(o['scanStatus']) ?? 'pending',
    sha256: asString(o['sha256']),
    createdAt: asString(o['createdAt']) ?? '',
    completed: o['completed'] !== false,
  };
}

/** CCWIS's documents of the case, in the categories the worker may read. Online only. */
export async function listCaseDocuments(deps: OnlineDeps, kind: CaseKind, caseId: string): Promise<CcwisDocument[]> {
  const s = caseSubject(kind, caseId);
  try {
    const rows = await deps.api.request<unknown[]>('GET', `/documents?subjectType=${encodeURIComponent(s.subjectType)}&subjectId=${encodeURIComponent(s.subjectId)}`);
    return (Array.isArray(rows) ? rows : []).map(parseDocument).filter((d): d is CcwisDocument => !!d && d.completed);
  } catch (e) {
    throw fromTransport(e);
  }
}

// ----- the local table ----------------------------------------------------------------------------------

export interface KeptDocument {
  documentId: string;
  kind: 'document' | 'person-photo';
  caseKind: CaseKind | null;
  caseId: string | null;
  personId: string | null;
  subjectType: string;
  subjectId: string;
  title: string;
  categoryKey: string;
  contentType: string;
  sizeBytes: number | null;
  sha256: string | null;
  vaultPath: string | null;
  wrappedKey: string | null;
  state: 'kept' | 'refused';
  createdAt: string | null;
  keptAt: string;
  checkedAt: string;
}

interface Row {
  document_id: string;
  kind: 'document' | 'person-photo';
  case_kind: CaseKind | null;
  case_id: string | null;
  person_id: string | null;
  subject_type: string;
  subject_id: string;
  title: string;
  category_key: string;
  content_type: string;
  size_bytes: number | null;
  sha256: string | null;
  vault_path: string | null;
  wrapped_key: string | null;
  state: 'kept' | 'refused';
  created_at: string | null;
  kept_at: string;
  checked_at: string;
}

const toKept = (r: Row): KeptDocument => ({
  documentId: r.document_id,
  kind: r.kind,
  caseKind: r.case_kind,
  caseId: r.case_id,
  personId: r.person_id,
  subjectType: r.subject_type,
  subjectId: r.subject_id,
  title: r.title,
  categoryKey: r.category_key,
  contentType: r.content_type,
  sizeBytes: r.size_bytes,
  sha256: r.sha256,
  vaultPath: r.vault_path,
  wrappedKey: r.wrapped_key,
  state: r.state,
  createdAt: r.created_at,
  keptAt: r.kept_at,
  checkedAt: r.checked_at,
});

async function upsertKept(db: Sql, k: KeptDocument): Promise<void> {
  await db.run(
    `INSERT INTO kept_document (document_id, kind, case_kind, case_id, person_id, subject_type, subject_id, title, category_key,
       content_type, size_bytes, sha256, vault_path, wrapped_key, state, created_at, kept_at, checked_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (document_id) DO UPDATE SET kind = excluded.kind, case_kind = excluded.case_kind, case_id = excluded.case_id,
       person_id = excluded.person_id, title = excluded.title, category_key = excluded.category_key, content_type = excluded.content_type,
       size_bytes = excluded.size_bytes, sha256 = excluded.sha256, vault_path = excluded.vault_path, wrapped_key = excluded.wrapped_key,
       state = excluded.state, created_at = excluded.created_at, kept_at = excluded.kept_at, checked_at = excluded.checked_at`,
    [
      k.documentId,
      k.kind,
      k.caseKind,
      k.caseId,
      k.personId,
      k.subjectType,
      k.subjectId,
      k.title,
      k.categoryKey,
      k.contentType,
      k.sizeBytes,
      k.sha256,
      k.vaultPath,
      k.wrappedKey,
      k.state,
      k.createdAt,
      k.keptAt,
      k.checkedAt,
    ],
  );
}

export async function getKept(db: Sql, documentId: string): Promise<KeptDocument | null> {
  const r = await db.get<Row>('SELECT * FROM kept_document WHERE document_id = ?', [documentId]);
  return r ? toKept(r) : null;
}

/** The case's kept documents, newest first. Works offline. */
export async function keptCaseDocuments(db: Sql, kind: CaseKind, caseId: string): Promise<KeptDocument[]> {
  const rows = await db.all<Row>(
    `SELECT * FROM kept_document WHERE kind = 'document' AND state = 'kept' AND case_kind = ? AND case_id = ? ORDER BY created_at DESC`,
    [kind, caseId],
  );
  return rows.map(toKept);
}

/** Bytes of files in the vault (attachments and kept documents), against mobile.settings maxFilesBytes. */
export async function storedBytes(db: Sql): Promise<number> {
  const a = await db.get<{ n: number | null }>('SELECT SUM(size_bytes) AS n FROM attachment');
  const k = await db.get<{ n: number | null }>(`SELECT SUM(size_bytes) AS n FROM kept_document WHERE state = 'kept'`);
  return Number(a?.n ?? 0) + Number(k?.n ?? 0);
}

// ----- download into the vault ----------------------------------------------------------------------------

/** GET /documents/:id/download, then the bytes from the presigned URL, then sealed in the vault. */
async function download(ctx: MediaContext, deps: OnlineDeps, doc: Pick<CcwisDocument, 'id' | 'sha256'>) {
  let link: { url: string; expiresInSeconds: number };
  try {
    link = await deps.api.request<{ url: string; expiresInSeconds: number }>('GET', `/documents/${encodeURIComponent(doc.id)}/download`);
  } catch (e) {
    throw fromTransport(e);
  }
  const settings = deps.settings();
  const room = settings.maxFilesBytes - (await storedBytes(ctx.db));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), settings.requestTimeoutSeconds * 10_000);
  let bytes: Uint8Array;
  let contentType: string | null = null;
  try {
    const res = await deps.fetch(link.url, { method: 'GET', signal: controller.signal });
    // An expired or refused presigned URL: the next try gets a fresh one.
    if (!res.ok) throw fail('DOWNLOAD_FAILED');
    contentType = (res.headers.get('content-type') ?? '').split(';')[0]!.trim() || null;
    const declared = Number(res.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > room) throw fail('NO_ROOM');
    bytes = new Uint8Array(await res.arrayBuffer());
  } catch (e) {
    if (e instanceof DocumentError) throw e;
    throw fail('OFFLINE');
  } finally {
    clearTimeout(timer);
  }
  if (bytes.byteLength > room) throw fail('NO_ROOM');
  const entry = await ctx.vault.put(`doc-${doc.id}`, bytes);
  if (doc.sha256 && entry.sha256 !== doc.sha256.toLowerCase()) {
    await ctx.vault.remove(entry).catch(() => undefined);
    throw fail('HASH_MISMATCH');
  }
  return { entry, contentType };
}

/** Keeps one of the case's documents on the device (the worker's "Keep on this device" switch). */
export async function keepDocument(ctx: MediaContext, deps: OnlineDeps, kind: CaseKind, caseId: string, doc: CcwisDocument): Promise<KeptDocument> {
  const existing = await getKept(ctx.db, doc.id);
  if (existing?.state === 'kept') return existing;
  const { entry } = await download(ctx, deps, doc);
  const now = nowIso(ctx);
  const kept: KeptDocument = {
    documentId: doc.id,
    kind: 'document',
    caseKind: kind,
    caseId,
    personId: null,
    subjectType: doc.subjectType,
    subjectId: doc.subjectId,
    title: doc.title,
    categoryKey: doc.categoryKey,
    contentType: doc.contentType,
    sizeBytes: entry.sizeBytes,
    sha256: entry.sha256,
    vaultPath: entry.vaultPath,
    wrappedKey: entry.wrappedKey,
    state: 'kept',
    createdAt: doc.createdAt || null,
    keptAt: now,
    checkedAt: now,
  };
  try {
    await upsertKept(ctx.db, kept);
  } catch (e) {
    await ctx.vault.remove(entry).catch(() => undefined);
    throw e;
  }
  ctx.db.touch('kept_document');
  return kept;
}

/** Removes a kept document from the device (the switch turned off). CCWIS keeps it. */
export async function releaseDocument(ctx: MediaContext, documentId: string): Promise<void> {
  const k = await getKept(ctx.db, documentId);
  if (!k) return;
  await ctx.db.run('DELETE FROM kept_document WHERE document_id = ?', [documentId]);
  if (k.vaultPath) await ctx.vault.remove({ vaultPath: k.vaultPath }).catch(() => undefined);
  ctx.db.touch('kept_document');
}

/** The kept file's bytes, decrypted in memory for the viewer. */
export async function readKept(ctx: MediaContext, documentId: string): Promise<Uint8Array> {
  const k = await getKept(ctx.db, documentId);
  if (!k || k.state !== 'kept' || !k.vaultPath || !k.wrappedKey) throw new Error('DOCUMENT_NOT_KEPT');
  return ctx.vault.read({ vaultPath: k.vaultPath, wrappedKey: k.wrappedKey });
}

// ----- person photos (MOB-SUM-02) ---------------------------------------------------------------------------

/** A refused photo (category not permitted) is asked about again after this long. */
export const PHOTO_RECHECK_MS = 24 * 3_600_000;
/** Photos fetched per sync, so one sync never waits long on photos. */
export const PHOTOS_PER_PASS = 20;

/** Each person on the device's cases and the photo document CCWIS gave (null when none or not permitted). */
async function wantedPhotos(db: Sql): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  for (const c of await brief.listCases(db)) {
    for (const p of c.data.people) {
      const id = p.photoDocumentId ?? null;
      if (!out.has(p.personId) || id) out.set(p.personId, id);
    }
  }
  return out;
}

export type PersonPhoto = { state: 'kept'; documentId: string; contentType: string } | { state: 'on-file' } | { state: 'none' };

/** What the person screen can show: the kept photo, "photo on file", or nothing. Works offline. */
export async function personPhoto(db: Sql, personId: string, photoDocumentId: string | null | undefined): Promise<PersonPhoto> {
  if (!photoDocumentId) return { state: 'none' };
  const k = await getKept(db, photoDocumentId);
  return k?.state === 'kept' && k.personId === personId ? { state: 'kept', documentId: k.documentId, contentType: k.contentType } : { state: 'on-file' };
}

/**
 * Fetches the photos of people on the device's cases that are not kept yet, and drops photos a person
 * no longer has. A refused photo (category not permitted, 403) is remembered and asked again a day
 * later; a photo still being checked (409) is tried on the next sync. Held in low-bandwidth mode.
 */
export async function syncPersonPhotos(ctx: MediaContext, deps: OnlineDeps): Promise<{ fetched: number; removed: number }> {
  const wanted = await wantedPhotos(ctx.db);
  const rows = (await ctx.db.all<Row>(`SELECT * FROM kept_document WHERE kind = 'person-photo'`)).map(toKept);
  let removed = 0;
  for (const r of rows) {
    if (r.personId && wanted.get(r.personId) === r.documentId) continue;
    await ctx.db.run('DELETE FROM kept_document WHERE document_id = ?', [r.documentId]);
    if (r.vaultPath) await ctx.vault.remove({ vaultPath: r.vaultPath }).catch(() => undefined);
    removed++;
  }
  let fetched = 0;
  if (!deps.lowBandwidth?.()) {
    const now = ctx.clock.now();
    const held = new Map(rows.map((r) => [r.documentId, r]));
    for (const [personId, documentId] of wanted) {
      if (!documentId || fetched >= PHOTOS_PER_PASS) continue;
      const have = held.get(documentId);
      if (have?.state === 'kept' && have.personId === personId) continue;
      if (have?.state === 'refused' && now - Date.parse(have.checkedAt) < PHOTO_RECHECK_MS) continue;
      const iso = nowIso(ctx);
      const base = {
        documentId,
        kind: 'person-photo' as const,
        caseKind: null,
        caseId: null,
        personId,
        subjectType: 'person.person',
        subjectId: personId,
        title: 'Person photo',
        categoryKey: 'person-photo',
        createdAt: null,
        keptAt: iso,
        checkedAt: iso,
      };
      try {
        const { entry, contentType } = await download(ctx, deps, { id: documentId, sha256: null });
        await upsertKept(ctx.db, {
          ...base,
          contentType: contentType?.startsWith('image/') ? contentType : 'image/jpeg',
          sizeBytes: entry.sizeBytes,
          sha256: entry.sha256,
          vaultPath: entry.vaultPath,
          wrappedKey: entry.wrappedKey,
          state: 'kept',
        });
        fetched++;
      } catch (e) {
        const code = e instanceof DocumentError ? e.code : 'DOWNLOAD_FAILED';
        if (code === 'OFFLINE') break;
        if (code === 'FORBIDDEN' || code === 'NOT_FOUND')
          await upsertKept(ctx.db, { ...base, contentType: 'image/jpeg', sizeBytes: null, sha256: null, vaultPath: null, wrappedKey: null, state: 'refused' });
      }
    }
  }
  if (fetched || removed) ctx.db.touch('kept_document');
  return { fetched, removed };
}

// ----- the case left the device (MOB-BRF-05) -------------------------------------------------------------

/**
 * Deletes what media holds for cases no longer on the device: kept documents, photos of people on no
 * case, and files already complete in CCWIS (with their previews and marks). Files still on their
 * way to CCWIS stay until they complete; the next pass removes them.
 */
export async function removeLeftCases(ctx: MediaContext): Promise<number> {
  const docs = await ctx.db.all<Row>(
    `SELECT * FROM kept_document
     WHERE (kind = 'document' AND NOT EXISTS (SELECT 1 FROM case_record c WHERE c.kind = kept_document.case_kind AND c.id = kept_document.case_id))
        OR (kind = 'person-photo' AND NOT EXISTS (SELECT 1 FROM case_person p WHERE p.person_id = kept_document.person_id))`,
  );
  const files = await ctx.db.all<{ id: string }>(
    `SELECT a.id FROM attachment a LEFT JOIN media_file m ON m.attachment_id = a.id
     WHERE a.state = 'complete' AND COALESCE(m.annotation_state, 'none') IN ('none', 'synced')
       AND NOT EXISTS (SELECT 1 FROM case_record c WHERE c.kind = a.case_kind AND c.id = a.case_id)`,
  );
  if (!docs.length && !files.length) return 0;
  const sealed: { vaultPath: string }[] = [];
  await ctx.db.transaction(async (tx) => {
    for (const d of docs) {
      await tx.run('DELETE FROM kept_document WHERE document_id = ?', [d.document_id]);
      if (d.vault_path) sealed.push({ vaultPath: d.vault_path });
    }
    for (const { id } of files) {
      const a = await tx.get<{ vault_path: string; preview_path: string | null }>('SELECT vault_path, preview_path FROM attachment WHERE id = ?', [id]);
      await repo.deleteMediaRows(tx, id);
      if (a) sealed.push({ vaultPath: a.vault_path }, ...(a.preview_path ? [{ vaultPath: a.preview_path }] : []));
    }
  });
  // The keys are gone with the rows; then the sealed files.
  for (const f of sealed) await ctx.vault.remove(f).catch(() => undefined);
  ctx.db.touch('kept_document', 'attachment', 'media_file', 'annotation');
  return docs.length + files.length;
}

/**
 * Files of the case still on their way to CCWIS (MOB-BRF-05: the case stays until they are sent).
 * A captured file waits for its note, whose command is in the outbox already.
 */
export async function caseHasUnsentFiles(db: Sql, kind: CaseKind, id: string): Promise<boolean> {
  const r = await db.get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM attachment WHERE case_kind = ? AND case_id = ? AND state NOT IN ('complete', 'captured')`,
    [kind, id],
  );
  return Number(r?.n ?? 0) > 0;
}
