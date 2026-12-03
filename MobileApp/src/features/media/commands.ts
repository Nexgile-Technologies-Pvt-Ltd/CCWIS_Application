import type { Sql } from '@/core/db/driver';
import type { CaseKind } from '@/core/api/types';
import * as attachments from '@/core/db/repos/attachments';
import * as contacts from '@/core/db/repos/contacts';
import * as outbox from '@/core/db/repos/outbox';
import { toZonedIso } from '@/core/util/time';
import { uuidv7 } from '@/core/util/ids';
import type { ServiceContext } from '@/services/context';
import { DOCUMENT_SUBJECTS, caseSubjectType, contactSubjectType, isHeavyMedia } from './rules';
import * as repo from './repo';

/**
 * The file commands media queues (Spec, tech §6.6; API contract §8.2 and §9), each inside the
 * caller's transaction:
 *   file.attach   { subjectType, subjectId, category, title, fileName, contentType, sizeBytes, sha256, indexFields? }
 *   file.complete { documentId }
 *   file.annotate { documentId, shapes, label, comment }
 * The attachment id is every command's recordId, so the CCWIS document id is the attachment id
 * (server change C7, idempotent uploads; the body diagram's markers hold these ids, tech §11.3).
 */
export type CommandContext = Pick<ServiceContext, 'random' | 'clock' | 'timeZone'>;

export interface AttachPayload {
  subjectType: string;
  subjectId: string;
  category: string;
  title: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
  indexFields?: Record<string, unknown>;
}

export interface QueueAttachInput {
  attachmentId: string;
  caseRef: { kind: CaseKind; id: string };
  subjectType: string;
  subjectId: string;
  category: string;
  title: string;
  indexFields?: Record<string, unknown> | null;
  /** Commands that must be applied first (for example the body diagram's body-diagram.save). */
  dependsOn?: readonly string[];
  now: string;
}

const OPEN: readonly outbox.OutboxState[] = ['queued', 'attention'];

function commandBase(ctx: CommandContext) {
  return {
    commandId: uuidv7(ctx.random, ctx.clock.now()),
    capturedAt: toZonedIso(ctx.clock.now(), ctx.timeZone),
    clockOffsetMs: ctx.clock.offsetMs(),
  };
}

async function commandsFor(tx: Sql, attachmentId: string, type: 'file.attach' | 'file.complete' | 'file.annotate', recordId = attachmentId) {
  return (await outbox.listForRecord(tx, recordId)).filter((i) => i.type === type);
}

/**
 * Queues file.attach for an attachment (MOB-ATT-02). Runs inside the caller's transaction. A call for
 * an attachment whose earlier file.attach is still unsent (queued, or refused) supersedes it; a call
 * while one is being sent, or after CCWIS applied one, is refused, since the document then exists.
 */
export async function queueAttach(tx: Sql, ctx: CommandContext, input: QueueAttachInput): Promise<string> {
  const a = await attachments.getAttachment(tx, input.attachmentId);
  if (!a) throw new Error('ATTACHMENT_NOT_FOUND');
  const earlier = await commandsFor(tx, a.id, 'file.attach');
  if (earlier.some((i) => i.state === 'sending' || i.state === 'applied')) throw new Error('ATTACHMENT_ALREADY_ATTACHED');
  for (const i of earlier) if (OPEN.includes(i.state)) await outbox.markSuperseded(tx, i.commandId, input.now);

  const payload: AttachPayload = {
    subjectType: input.subjectType,
    subjectId: input.subjectId,
    category: input.category,
    title: input.title.trim(),
    fileName: a.fileName,
    contentType: a.contentType,
    sizeBytes: a.sizeBytes,
    sha256: a.sha256,
    ...(input.indexFields && Object.keys(input.indexFields).length ? { indexFields: input.indexFields } : {}),
  };
  const base = commandBase(ctx);
  await outbox.enqueue(tx, {
    ...base,
    type: 'file.attach',
    caseRef: input.caseRef,
    recordId: a.id,
    dependsOn: input.dependsOn ?? [],
    payload,
    // Photos, video and audio wait in low-bandwidth mode (MOB-ATT-08); scans and documents do not.
    media: isHeavyMedia(a.kind),
    now: input.now,
  });
  const mf = await repo.ensureMediaFile(tx, a.id);
  if (mf.sendNow) await outbox.setSendNow(tx, [base.commandId], input.now);
  await repo.updateMediaFile(tx, a.id, { lastError: null, indexFields: input.indexFields ?? null });
  await attachments.updateAttachment(tx, a.id, { state: 'attaching', title: payload.title, category: input.category }, input.now);
  return base.commandId;
}

/** After the upload: CCWIS hashes, checks the size and scans the file (Spec, tech §6.6 step 5). */
export async function queueComplete(tx: Sql, ctx: CommandContext, a: attachments.Attachment, now: string): Promise<string> {
  for (const i of await commandsFor(tx, a.id, 'file.complete')) if (OPEN.includes(i.state)) await outbox.markSuperseded(tx, i.commandId, now);
  const base = commandBase(ctx);
  await outbox.enqueue(tx, {
    ...base,
    type: 'file.complete',
    caseRef: { kind: a.caseKind, id: a.caseId },
    recordId: a.id,
    payload: { documentId: a.documentId ?? a.id },
    now,
  });
  await attachments.updateAttachment(tx, a.id, { state: 'completing', uploadUrl: null, uploadExpiresAt: null }, now);
  await repo.updateMediaFile(tx, a.id, { uploadAttempts: 0, nextUploadAt: null, lastError: null });
  return base.commandId;
}

/**
 * Queues the photo's annotation (MOB-ATT-07) once CCWIS holds the completed original; until then it
 * waits on the device ('pending'). A newer edit supersedes an unsent older one.
 */
export async function queueAnnotation(tx: Sql, ctx: CommandContext, attachmentId: string, now: string): Promise<boolean> {
  const a = await attachments.getAttachment(tx, attachmentId);
  const note = await repo.getAnnotationFor(tx, attachmentId);
  if (!a || !note) return false;
  if (a.state !== 'complete') {
    await repo.updateMediaFile(tx, a.id, { annotationState: 'pending', annotationError: null });
    return false;
  }
  for (const i of await outbox.listForRecord(tx, note.id)) if (i.type === 'file.annotate' && OPEN.includes(i.state)) await outbox.markSuperseded(tx, i.commandId, now);
  const base = commandBase(ctx);
  await outbox.enqueue(tx, {
    ...base,
    type: 'file.annotate',
    caseRef: { kind: a.caseKind, id: a.caseId },
    recordId: note.id,
    payload: { documentId: a.documentId ?? a.id, shapes: note.shapes, label: note.label, comment: note.comment },
    now,
  });
  await repo.updateMediaFile(tx, a.id, { annotationState: 'queued', annotationError: null });
  return true;
}

// ----- owners ----------------------------------------------------------------------------------------

/**
 * Owners media files on CCWIS by itself (MOB-ATT-02): a contact note, the case, or a person on it.
 * Any other owner type (for example the body diagram's 'body-marker' and 'body-diagram') belongs to
 * its feature, which calls queueAttach itself (tech §11.5).
 */
export const OWNER = { contact: 'contact', case: 'case', person: 'person' } as const;

export interface OwnerSubject {
  subjectType: string;
  subjectId: string;
  /** CCWIS already holds the owner, so file.attach can go now. */
  ready: boolean;
}

export async function ownerSubject(tx: Sql, a: Pick<attachments.Attachment, 'ownerType' | 'ownerId' | 'caseKind' | 'caseId'>): Promise<OwnerSubject | null> {
  switch (a.ownerType) {
    case OWNER.contact: {
      const c = await contacts.getContact(tx, a.ownerId);
      if (!c) return null;
      // A note CCWIS applied has a version; a draft or a queued note does not yet (Spec, tech §6.6 step 2).
      return { subjectType: contactSubjectType(c.caseKind), subjectId: c.id, ready: c.version !== null };
    }
    case OWNER.case:
      return { subjectType: caseSubjectType(a.caseKind), subjectId: a.caseId, ready: true };
    case OWNER.person:
      return { subjectType: DOCUMENT_SUBJECTS.person, subjectId: a.ownerId, ready: true };
    default:
      return null;
  }
}

export function ownedByMedia(ownerType: string): boolean {
  return (Object.values(OWNER) as string[]).includes(ownerType);
}

/**
 * Queues file.attach for captured files whose owner CCWIS now holds. Runs when a note is applied
 * (handlers.ts) and on every file step (a sweep, in case the session was not bound then).
 */
export async function releaseCaptured(tx: Sql, ctx: CommandContext, now: string, owner?: { type: string; id: string }): Promise<number> {
  const rows = owner
    ? (await attachments.listAttachments(tx, owner.type, owner.id)).filter((a) => a.state === 'captured')
    : await attachments.listAttachmentsInState(tx, ['captured']);
  let n = 0;
  for (const a of rows) {
    if (!ownedByMedia(a.ownerType)) continue;
    const s = await ownerSubject(tx, a);
    if (!s?.ready) continue;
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
    n += 1;
  }
  return n;
}

/** Queues annotations that were waiting for their photo to complete. */
export async function releaseAnnotations(tx: Sql, ctx: CommandContext, now: string): Promise<number> {
  const rows = await tx.all<{ attachment_id: string }>(
    `SELECT m.attachment_id FROM media_file m JOIN attachment a ON a.id = m.attachment_id WHERE m.annotation_state = 'pending' AND a.state = 'complete'`,
  );
  let n = 0;
  for (const r of rows) if (await queueAnnotation(tx, ctx, r.attachment_id, now)) n += 1;
  return n;
}

/** The latest file command for an attachment, to tell where a refused file stopped. */
export async function lastFileCommand(tx: Sql, attachmentId: string): Promise<outbox.OutboxItem | null> {
  const items = (await outbox.listForRecord(tx, attachmentId)).filter((i) => i.type === 'file.attach' || i.type === 'file.complete');
  return items[items.length - 1] ?? null;
}
