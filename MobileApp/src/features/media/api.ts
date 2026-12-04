import type { CaseKind, MobileSettings } from '@/core/api/types';
import type { Sql } from '@/core/db/driver';
import * as attachments from '@/core/db/repos/attachments';
import * as brief from '@/core/db/repos/briefcase';
import { getMetaJson } from '@/core/db/repos/meta';
import * as outbox from '@/core/db/repos/outbox';
import { newId, nowIso, type ServiceContext } from '@/services/context';
import { checkAnnotation, type AnnotationProblem, type Shape } from './annotations';
import {
  OWNER,
  lastFileCommand,
  ownedByMedia,
  ownerSubject,
  queueAnnotation,
  queueAttach,
  type AttachPayload,
} from './commands';
import type { MediaContext } from './context';
import {
  DEFAULT_DOCUMENT_CATEGORIES,
  DOCUMENT_CATEGORY_TABLE,
  MAX_UPLOAD_BYTES,
  checkFileDetails,
  isHeavyMedia,
  normaliseType,
  safeFileName,
  type FieldProblem,
} from './rules';
import * as repo from './repo';

/**
 * The attachment API (MOB-ATT-01..08, MOB-VIS-08). Screens and other features (the body diagram's
 * marker photos and PDF, MOB-BODY-06/07) use these. Each service writes local data, and its outbox
 * command when there is one, in one transaction; the sync engine sends. See ATTACHMENTS.md.
 */
export type { MediaContext } from './context';
export { bindMedia } from './context';
export { queueAttach, OWNER, type QueueAttachInput, type AttachPayload } from './commands';
export type { Attachment, AttachmentKind, AttachmentState } from '@/core/db/repos/attachments';

export interface OwnerRef {
  /** 'contact' | 'case' | 'person' (media files these on CCWIS), or a feature's own type ('body-marker', 'body-diagram'). */
  type: string;
  id: string;
}

export interface StoreFileInput {
  caseRef: { kind: CaseKind; id: string };
  owner: OwnerRef;
  kind: attachments.AttachmentKind;
  category: string;
  title: string;
  fileName: string;
  contentType: string;
  bytes: Uint8Array;
  /** A compressed JPEG copy for lists (MOB-ATT-08). */
  preview?: Uint8Array | null;
  facts?: { width?: number | null; height?: number | null; durationMs?: number | null; pageCount?: number | null; convertedFrom?: string | null };
  /** CCWIS index fields of the category (documents.controller.ts:33), passed through to file.attach. */
  indexFields?: Record<string, unknown> | null;
}

export class MediaInputError extends Error {
  constructor(readonly problems: readonly FieldProblem[]) {
    super('MEDIA_INPUT_INVALID');
  }
}

/**
 * Seals the bytes into the vault with their SHA-256 and size (MOB-ATT-01, MOB-ATT-04; tech §6.6
 * step 1) and records the attachment. A file whose owner CCWIS already holds (a synced note, the case,
 * a person) is queued for upload at once; a file on a note not yet applied waits for it. Files of any
 * other owner type wait until their feature calls queueAttach.
 */
/** C7: the largest file the agency lets the app attach (mobile.settings upload-max-bytes, from bootstrap). */
export async function uploadLimit(db: Sql): Promise<number> {
  return (await getMetaJson<MobileSettings>(db, 'settings'))?.uploadMaxBytes ?? MAX_UPLOAD_BYTES;
}

export async function storeFile(ctx: MediaContext, input: StoreFileInput): Promise<{ attachmentId: string }> {
  const contentType = normaliseType(input.contentType);
  const problems = checkFileDetails({ title: input.title, category: input.category, sizeBytes: input.bytes.byteLength, contentType }, await uploadLimit(ctx.db));
  if (problems.length) throw new MediaInputError(problems);
  const id = newId(ctx);
  const entry = await ctx.vault.put(id, input.bytes);
  const preview = input.preview?.byteLength ? await ctx.vault.put(`${id}.preview`, input.preview) : null;
  const now = nowIso(ctx);
  try {
    await ctx.db.transaction(async (tx) => {
      await attachments.insertAttachment(tx, {
        id,
        caseKind: input.caseRef.kind,
        caseId: input.caseRef.id,
        ownerType: input.owner.type,
        ownerId: input.owner.id,
        kind: input.kind,
        category: input.category,
        title: input.title.trim(),
        fileName: safeFileName(input.fileName, contentType),
        contentType,
        sizeBytes: entry.sizeBytes,
        sha256: entry.sha256,
        vaultPath: entry.vaultPath,
        wrappedKey: entry.wrappedKey,
        previewPath: preview?.vaultPath ?? null,
        documentId: null,
        uploadUrl: null,
        uploadExpiresAt: null,
        state: 'captured',
        holdForBandwidth: isHeavyMedia(input.kind),
        capturedAt: now,
        updatedAt: now,
      });
      await repo.insertMediaFile(tx, { attachmentId: id, previewWrappedKey: preview?.wrappedKey ?? null, ...(input.facts ?? {}) });
      if (input.indexFields) await repo.updateMediaFile(tx, id, { indexFields: input.indexFields });
      if (ownedByMedia(input.owner.type)) {
        const a = (await attachments.getAttachment(tx, id))!;
        const s = await ownerSubject(tx, a);
        if (s?.ready)
          await queueAttach(tx, ctx, {
            attachmentId: id,
            caseRef: input.caseRef,
            subjectType: s.subjectType,
            subjectId: s.subjectId,
            category: input.category,
            title: input.title,
            indexFields: input.indexFields ?? null,
            now,
          });
      }
    });
  } catch (e) {
    await ctx.vault.remove(entry).catch(() => undefined);
    if (preview) await ctx.vault.remove(preview).catch(() => undefined);
    throw e;
  }
  ctx.db.touch('attachment', 'media_file', 'outbox');
  ctx.requestSync?.('submit');
  return { attachmentId: id };
}

// ----- reading -----------------------------------------------------------------------------------------

/** The original file's bytes, decrypted in memory only (never written to temporary files, MOB-SEC-01). */
export async function readFile(ctx: MediaContext, attachmentId: string): Promise<Uint8Array> {
  const a = await attachments.getAttachment(ctx.db, attachmentId);
  if (!a) throw new Error('ATTACHMENT_NOT_FOUND');
  return ctx.vault.read(a);
}

/** The compressed preview's bytes, or null when the file has none (video, audio, documents). */
export async function readPreview(ctx: MediaContext, attachmentId: string): Promise<Uint8Array | null> {
  const a = await attachments.getAttachment(ctx.db, attachmentId);
  const mf = await repo.getMediaFile(ctx.db, attachmentId);
  if (!a?.previewPath || !mf?.previewWrappedKey) return null;
  return ctx.vault.read({ vaultPath: a.previewPath, wrappedKey: mf.previewWrappedKey });
}

export type AttachmentStatus =
  | { key: 'on-device'; label: string }
  | { key: 'waiting'; label: string }
  | { key: 'held'; label: string }
  | { key: 'sending'; label: string }
  | { key: 'in-ccwis'; label: string }
  | { key: 'attention'; label: string; error: repo.MediaError | null };

/** What the worker sees for a file (functional spec §6 states; MOB-ATT-08 held media). */
export function attachmentStatus(a: attachments.Attachment, mf: repo.MediaFile | null, lowBandwidth: boolean): AttachmentStatus {
  switch (a.state) {
    case 'captured':
      return { key: 'on-device', label: 'Saved on this device. It sends after the record it belongs to.' };
    case 'complete':
      return { key: 'in-ccwis', label: 'In CCWIS' };
    case 'attention':
      return { key: 'attention', label: mf?.lastError?.message ?? 'Needs attention', error: mf?.lastError ?? null };
    default:
      if (lowBandwidth && isHeavyMedia(a.kind) && !mf?.sendNow) return { key: 'held', label: 'Held for a better connection' };
      if (a.state === 'attaching') return { key: 'waiting', label: 'Saved on this device. It will send when CCWIS is reachable.' };
      return { key: 'sending', label: 'Sending' };
  }
}

export interface AttachmentView {
  attachment: attachments.Attachment;
  file: repo.MediaFile | null;
  annotation: repo.Annotation | null;
  status: AttachmentStatus;
}

export async function listOwnerAttachments(db: Sql, owner: OwnerRef, lowBandwidth = false): Promise<AttachmentView[]> {
  return views(db, await attachments.listAttachments(db, owner.type, owner.id), lowBandwidth);
}

export async function listCaseAttachments(db: Sql, caseRef: { kind: CaseKind; id: string }, lowBandwidth = false): Promise<AttachmentView[]> {
  return views(db, await repo.listForCase(db, caseRef.kind, caseRef.id), lowBandwidth);
}

export async function getAttachmentView(db: Sql, id: string, lowBandwidth = false): Promise<AttachmentView | null> {
  const a = await attachments.getAttachment(db, id);
  return a ? (await views(db, [a], lowBandwidth))[0]! : null;
}

async function views(db: Sql, rows: readonly attachments.Attachment[], lowBandwidth: boolean): Promise<AttachmentView[]> {
  const out: AttachmentView[] = [];
  for (const a of rows) {
    const file = await repo.getMediaFile(db, a.id);
    out.push({ attachment: a, file, annotation: await repo.getAnnotationFor(db, a.id), status: attachmentStatus(a, file, lowBandwidth) });
  }
  return out;
}

/**
 * Files not yet complete in CCWIS. A file whose document exists but whose upload has not finished has
 * no outbox command, so the sign-out rule (MOB-AUTH-05) and the sync center count these too.
 */
export async function unsentFileCount(db: Sql): Promise<number> {
  const r = await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM attachment WHERE state <> 'complete'`);
  return Number(r?.n ?? 0);
}

/** Categories to offer: the agency's `document-category` table when on the device, else CCWIS's defaults. */
export async function documentCategories(db: Sql): Promise<{ key: string; label: string }[]> {
  const t = await brief.getRefData(db, DOCUMENT_CATEGORY_TABLE);
  const all = t?.values.length ? t.values.map((v) => ({ key: v.key, label: v.label })) : [...DEFAULT_DOCUMENT_CATEGORIES];
  // Person photos are restricted to roles granted the category (CCWIS increment 214).
  return all.filter((c) => c.key !== 'person-photo');
}

// ----- the worker's actions -----------------------------------------------------------------------------

/** Changes the title or category of a file CCWIS does not hold yet (captured, or refused at attach). */
export async function updateDetails(ctx: ServiceContext, attachmentId: string, d: { title?: string; category?: string }): Promise<FieldProblem[]> {
  const a = await attachments.getAttachment(ctx.db, attachmentId);
  if (!a) throw new Error('ATTACHMENT_NOT_FOUND');
  if (!(a.state === 'captured' || (a.state === 'attention' && !a.documentId))) throw new Error('ATTACHMENT_READ_ONLY');
  const title = (d.title ?? a.title).trim();
  const category = d.category ?? a.category;
  const problems = checkFileDetails({ title, category, sizeBytes: a.sizeBytes, contentType: a.contentType }, await uploadLimit(ctx.db));
  if (problems.length) return problems;
  await attachments.updateAttachment(ctx.db, a.id, { title, category }, nowIso(ctx));
  ctx.db.touch('attachment');
  return [];
}

/**
 * Sends a refused or failed file again as a new command (Spec, tech §6.5: "a fixed item is sent as a
 * new command"): refused at attach, file.attach again with the current title and category; refused
 * at completion or after a hash mismatch, a fresh upload and file.complete again.
 */
export async function retryAttachment(ctx: ServiceContext, attachmentId: string): Promise<void> {
  const now = nowIso(ctx);
  await ctx.db.transaction(async (tx) => {
    const a = await attachments.getAttachment(tx, attachmentId);
    if (!a || a.state !== 'attention') throw new Error('NOTHING_TO_RETRY');
    const last = await lastFileCommand(tx, a.id);
    if (!a.documentId) {
      const prev = last?.type === 'file.attach' ? (last.payload as AttachPayload) : null;
      const s = prev ? { subjectType: prev.subjectType, subjectId: prev.subjectId } : await ownerSubject(tx, a);
      if (!s) throw new Error('OWNER_NOT_ON_DEVICE');
      const mf = await repo.ensureMediaFile(tx, a.id);
      await queueAttach(tx, ctx, {
        attachmentId: a.id,
        caseRef: { kind: a.caseKind, id: a.caseId },
        subjectType: s.subjectType,
        subjectId: s.subjectId,
        category: a.category,
        title: a.title,
        indexFields: mf.indexFields,
        now,
      });
      return;
    }
    if (last?.state === 'attention') await outbox.markSuperseded(tx, last.commandId, now);
    await attachments.updateAttachment(tx, a.id, { state: 'upload', uploadUrl: null, uploadExpiresAt: null }, now);
    await repo.updateMediaFile(tx, a.id, { uploadAttempts: 0, nextUploadAt: null, lastError: null, serverSha256: null });
  });
  ctx.db.touch('attachment', 'media_file', 'outbox');
  ctx.requestSync?.('submit');
}

/**
 * Deletes a file CCWIS has no document for (captured, or refused at attach). Once CCWIS made the
 * document, the file stays until it completes (Spec, tech §3.1 principle 5).
 */
export async function discardAttachment(ctx: MediaContext, attachmentId: string): Promise<void> {
  const a = await attachments.getAttachment(ctx.db, attachmentId);
  if (!a) return;
  if (!(a.state === 'captured' || (a.state === 'attention' && !a.documentId))) throw new Error('ATTACHMENT_IN_CCWIS');
  const mf = await repo.getMediaFile(ctx.db, a.id);
  const now = nowIso(ctx);
  await ctx.db.transaction(async (tx) => {
    for (const i of await outbox.listForRecord(tx, a.id)) {
      if (i.state === 'sending' || i.state === 'applied') throw new Error('ATTACHMENT_IN_CCWIS');
      if (i.state === 'queued' || i.state === 'attention') await outbox.markSuperseded(tx, i.commandId, now);
    }
    await repo.deleteMediaRows(tx, a.id);
  });
  // The database no longer holds the keys; delete the sealed files.
  await ctx.vault.remove(a).catch(() => undefined);
  if (a.previewPath && mf?.previewWrappedKey) await ctx.vault.remove({ vaultPath: a.previewPath }).catch(() => undefined);
  ctx.db.touch('attachment', 'media_file', 'outbox', 'annotation');
}

/**
 * Low-bandwidth mode, the worker's choice (MOB-ATT-08): send these files now. With 'all', every held
 * photo, video and audio file.
 */
export async function sendNow(ctx: ServiceContext, which: readonly string[] | 'all'): Promise<void> {
  const now = nowIso(ctx);
  await ctx.db.transaction(async (tx) => {
    const ids =
      which === 'all'
        ? (await tx.all<{ id: string }>(`SELECT id FROM attachment WHERE state <> 'complete'`)).map((r) => r.id)
        : [...which];
    for (const id of ids) {
      await repo.updateMediaFile(tx, id, { sendNow: true, nextUploadAt: null });
      const open = (await outbox.listForRecord(tx, id)).filter((i) => i.state === 'queued').map((i) => i.commandId);
      await outbox.setSendNow(tx, open, now);
    }
  });
  ctx.db.touch('media_file', 'outbox', 'attachment');
  ctx.requestSync?.('submit');
}

// ----- annotation (MOB-ATT-07) ---------------------------------------------------------------------------

export type AnnotationResult = { ok: true; annotationId: string; queued: boolean } | { ok: false; problems: AnnotationProblem[] };

/**
 * Saves the photo's marks, label and comment beside it; the photo itself never changes. Queued as
 * file.annotate once CCWIS holds the completed photo (server change C20).
 */
export async function saveAnnotation(
  ctx: ServiceContext,
  attachmentId: string,
  input: { shapes: readonly Shape[] | unknown; label: string | null; comment: string | null },
): Promise<AnnotationResult> {
  const checked = checkAnnotation({ shapes: input.shapes, label: input.label, comment: input.comment });
  if (!checked.ok) return checked;
  const now = nowIso(ctx);
  const out = await ctx.db.transaction(async (tx) => {
    const a = await attachments.getAttachment(tx, attachmentId);
    if (!a) throw new Error('ATTACHMENT_NOT_FOUND');
    if (a.kind !== 'photo') throw new Error('NOT_A_PHOTO');
    const existing = await repo.getAnnotationFor(tx, a.id);
    const id = existing?.id ?? newId(ctx);
    await repo.upsertAnnotation(tx, { id, attachmentId: a.id, ...checked.value, updatedAt: now });
    const queued = await queueAnnotation(tx, ctx, a.id, now);
    return { annotationId: id, queued };
  });
  ctx.db.touch('annotation', 'media_file', 'outbox');
  if (out.queued) ctx.requestSync?.('submit');
  return { ok: true, ...out };
}

export async function getAnnotation(db: Sql, attachmentId: string): Promise<repo.Annotation | null> {
  return repo.getAnnotationFor(db, attachmentId);
}

/** An owner reference for a contact note (MOB-ATT-02), for screens. */
export const contactOwner = (contactId: string): OwnerRef => ({ type: OWNER.contact, id: contactId });
export const caseOwner = (caseId: string): OwnerRef => ({ type: OWNER.case, id: caseId });
