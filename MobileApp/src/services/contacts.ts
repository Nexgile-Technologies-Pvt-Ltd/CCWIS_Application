import type { Sql } from '@/core/db/driver';
import * as brief from '@/core/db/repos/briefcase';
import * as contacts from '@/core/db/repos/contacts';
import * as outbox from '@/core/db/repos/outbox';
import { getMetaJson } from '@/core/db/repos/meta';
import {
  draftFromNote,
  emptyDraft,
  mayMeetFaceToFace,
  toRequestBody,
  validateDraft,
  type ContactDraft,
  type ValidationContext,
} from '@/core/domain/contact-note-rules';
import { ContactReviseBody, richNoteText, type RichNote } from '@/core/domain/contact-note-schema';
import { mergeFields, applyChoices } from '@/core/sync/conflicts';
import * as conflictRepo from '@/core/db/repos/conflicts';
import { toZonedIso } from '@/core/util/time';
import type { CaseKind, ConflictRule } from '@/core/api/types';
import type { ErrorDetail } from '@/core/shared';
import { deviceNowIso, newId, nowIso, type ServiceContext } from './context';

/**
 * Visit capture services (MOB-VIS-01..07, MOB-SYNC-02..05). Each writes the note and its outbox
 * command in one local transaction; nothing is sent from here — the sync engine sends.
 */

/** 24 hours after CCWIS saved the note (contact-edit-window, cps-ir.rules.ts and rfs.ts); D5 may change it. */
export const EDIT_WINDOW_HOURS = 24;

export async function validationContext(db: Sql, kind: CaseKind, caseId: string, now: number): Promise<ValidationContext> {
  const c = await brief.getCase(db, kind, caseId);
  if (!c) throw new Error('CASE_NOT_ON_DEVICE');
  const codes: ValidationContext['codes'] = {};
  for (const key of ['contact-type', 'contact-purpose', 'contact-location', 'contact-direction'] as const) {
    const t = await brief.getRefData(db, key);
    if (t) codes[key] = t.values.map((v) => v.key);
  }
  if (codes['contact-purpose'] && c.data.contactPurposes.length) codes['contact-purpose'] = [...c.data.contactPurposes];
  return {
    kind,
    required: c.data.contactSettings.required,
    now,
    memberIds: new Set(c.data.people.map((p) => p.personId)),
    reportReceivedAt: c.data.reportReceivedAt ?? null,
    codes,
  };
}

/** MOB-VIS-01: a new visit note, saved on the device at once (MOB-VIS-03). */
export async function newVisit(ctx: ServiceContext, kind: CaseKind, caseId: string, preset: Partial<ContactDraft> = {}): Promise<string> {
  const id = newId(ctx);
  await contacts.saveDraft(ctx.db, {
    id,
    caseKind: kind,
    caseId,
    draft: { ...emptyDraft(), ...preset },
    now: nowIso(ctx),
    nowDevice: deviceNowIso(ctx),
  });
  ctx.db.touch('contact');
  return id;
}

/** MOB-VIS-03: every change is written to the encrypted store at once. */
export async function saveDraft(ctx: ServiceContext, id: string, draft: ContactDraft): Promise<void> {
  const c = await contacts.getContact(ctx.db, id);
  if (!c) throw new Error('NOTE_NOT_FOUND');
  if (!isEditable(c, ctx.clock.now())) throw new Error('NOTE_READ_ONLY');
  await contacts.updateDraftOnly(ctx.db, id, draft, nowIso(ctx));
  ctx.db.touch('contact');
}

/** MOB-VIS-04: the Start and End buttons use corrected (server) time in the agency's zone. */
export function stamp(ctx: Pick<ServiceContext, 'clock' | 'timeZone'>): string {
  // Whole minutes, as the web's time inputs record them.
  const ms = Math.floor(ctx.clock.now() / 60000) * 60000;
  return toZonedIso(ms, ctx.timeZone);
}

export function isEditable(c: contacts.ContactRecord, now: number): boolean {
  if (c.state === 'draft' || c.state === 'attention') return true;
  return false;
}

/** Inside the edit window a synced note can be corrected; after it, only an addendum (MOB-VIS-07). */
export function correctionKind(c: contacts.ContactRecord, now: number): 'correction' | 'addendum' | 'none' {
  if (c.state !== 'synced') return 'none';
  if (c.server && typeof c.server.editable === 'boolean') {
    if (c.server.editable && withinWindow(c, now)) return 'correction';
    return 'addendum';
  }
  return withinWindow(c, now) ? 'correction' : 'addendum';
}

function withinWindow(c: contacts.ContactRecord, now: number): boolean {
  const savedAt = c.server?.createdAt ?? c.syncedAt;
  if (!savedAt) return false;
  return now < Date.parse(savedAt) + EDIT_WINDOW_HOURS * 3600_000;
}

export type SubmitResult = { ok: true; commandId: string } | { ok: false; errors: ErrorDetail[] };

/**
 * MOB-VIS-07: submit makes the note read-only and queues it. A first submit sends contact.record
 * with the device-made id as the record id (C4); a correction of a synced note sends contact.update
 * with the version the device had (If-Match); a fix after a refusal is sent as a new command.
 */
export async function submitVisit(ctx: ServiceContext, id: string): Promise<SubmitResult> {
  const c = await contacts.getContact(ctx.db, id);
  if (!c?.draft) throw new Error('NOTE_NOT_FOUND');
  if (!isEditable(c, ctx.clock.now())) throw new Error('NOTE_READ_ONLY');
  const vctx = await validationContext(ctx.db, c.caseKind, c.caseId, ctx.clock.now());
  const errors = validateDraft(c.draft, vctx);
  if (errors.length) {
    await contacts.setContactState(ctx.db, id, c.state, nowIso(ctx), { errors });
    ctx.db.touch('contact');
    return { ok: false, errors };
  }
  const body = toRequestBody(c.caseKind, c.draft);
  const commandId = newId(ctx);
  const now = nowIso(ctx);
  const capturedAt = toZonedIso(ctx.clock.now(), ctx.timeZone);
  // A note CCWIS already holds (it has a version) is corrected with contact.update.
  const isCorrection = c.version !== null;
  await ctx.db.transaction(async (tx) => {
    // A refused command is kept, superseded by the fixed one (Spec, tech §6.5).
    for (const prev of await outbox.listForRecord(tx, id)) {
      if (prev.state === 'attention') await outbox.markSuperseded(tx, prev.commandId, now);
    }
    await outbox.enqueue(tx, {
      commandId,
      type: isCorrection ? 'contact.update' : 'contact.record',
      caseRef: { kind: c.caseKind, id: c.caseId },
      recordId: id,
      baseVersion: isCorrection ? c.version : null,
      payload: body,
      capturedAt,
      clockOffsetMs: ctx.clock.offsetMs(),
      priority: outbox.priorityOf('contact.record', { faceToFace: mayMeetFaceToFace(c.caseKind, c.draft!) }),
      now,
    });
    await contacts.setContactState(tx, id, 'queued', now, { submittedAt: now, errors: null });
    for (const hook of ctx.hooks?.onNoteSubmitted ?? [])
      await hook(tx, ctx, { contactId: id, caseKind: c.caseKind, caseId: c.caseId, commandId, type: isCorrection ? 'contact.update' : 'contact.record', now });
  });
  ctx.db.touch('contact', 'outbox');
  ctx.requestSync?.('submit');
  return { ok: true, commandId };
}

/** Opens a synced note for correction inside the edit window (MOB-VIS-07). */
export async function beginCorrection(ctx: ServiceContext, id: string): Promise<void> {
  const c = await contacts.getContact(ctx.db, id);
  if (!c?.server) throw new Error('NOTE_NOT_FOUND');
  if (correctionKind(c, ctx.clock.now()) !== 'correction') throw new Error('EDIT_WINDOW_CLOSED');
  await contacts.beginCorrection(ctx.db, id, draftFromNote(c.server), nowIso(ctx));
  ctx.db.touch('contact');
}

/** After the edit window, a correction becomes an addendum (contact.revise; MOB-VIS-07, MA13, D5). */
export async function addAddendum(ctx: ServiceContext, id: string, narrative: string): Promise<SubmitResult> {
  const c = await contacts.getContact(ctx.db, id);
  if (!c) throw new Error('NOTE_NOT_FOUND');
  const parsed = ContactReviseBody.safeParse({ narrative });
  if (!parsed.success) return { ok: false, errors: [{ field: 'narrative', code: 'REQUIRED', message: 'Write the notes.' }] };
  const commandId = newId(ctx);
  const now = nowIso(ctx);
  await ctx.db.transaction(async (tx) => {
    await outbox.enqueue(tx, {
      commandId,
      type: 'contact.revise',
      caseRef: { kind: c.caseKind, id: c.caseId },
      recordId: id,
      payload: parsed.data,
      capturedAt: toZonedIso(ctx.clock.now(), ctx.timeZone),
      clockOffsetMs: ctx.clock.offsetMs(),
      now,
    });
  });
  ctx.db.touch('outbox', 'contact');
  ctx.requestSync?.('submit');
  return { ok: true, commandId };
}

/** Deletes a draft that was never sent. Anything submitted stays until CCWIS confirms it. */
export async function discardDraft(ctx: ServiceContext, id: string): Promise<void> {
  const c = await contacts.getContact(ctx.db, id);
  if (!c) return;
  if (c.state !== 'draft' || c.version !== null || c.submittedAt) throw new Error('NOT_A_NEW_DRAFT');
  await contacts.deleteContact(ctx.db, id);
  ctx.db.touch('contact');
}

/**
 * MOB-SYNC-05: after a 409 on a correction, compare field by field against the newer CCWIS copy.
 * Device-only changes are re-applied automatically; fields changed on both sides follow the agency
 * rule, and the worker chooses where the rule says so.
 */
export async function prepareConflict(ctx: ServiceContext, id: string): Promise<conflictRepo.ConflictRecord | null> {
  const c = await contacts.getContact(ctx.db, id);
  if (!c?.draft || !c.base || !c.server) return null;
  const items = await outbox.listForRecord(ctx.db, id);
  const failed = [...items].reverse().find((i) => i.state === 'attention' && i.reason === 'conflict');
  if (!failed) return null;
  const rules = (await getMetaJson<ConflictRule[]>(ctx.db, 'conflict_rules')) ?? [];
  // The narrative is the plain text of the rich note, so the notes are compared once, as `notes`.
  const base = withoutNarrative(toRequestBody(c.caseKind, draftFromNote(c.base)));
  const device = withoutNarrative(toRequestBody(c.caseKind, c.draft));
  const server = withoutNarrative(toRequestBody(c.caseKind, draftFromNote(c.server)));
  const outcome = mergeFields('contact', base, device, server, rules);
  const record = {
    id: newId(ctx),
    commandId: failed.commandId,
    recordType: 'contact',
    recordId: id,
    base,
    local: device,
    server: { ...server, __version: c.server.version },
    fields: outcome.conflicts,
    createdAt: nowIso(ctx),
  };
  const existing = (await conflictRepo.listOpenConflicts(ctx.db)).find((x) => x.commandId === failed.commandId);
  if (existing) return existing;
  await conflictRepo.insertConflict(ctx.db, record);
  ctx.db.touch('conflict');
  if (outcome.settled) await resolveConflict(ctx, record.id, {});
  return (await conflictRepo.getConflict(ctx.db, record.id))!;
}

function withoutNarrative(body: Record<string, unknown>): Record<string, unknown> {
  const { narrative: _n, ...rest } = body;
  return rest;
}

/** The worker's choices; the merged note is sent as a new contact.update on CCWIS's version. */
export async function resolveConflict(ctx: ServiceContext, conflictId: string, choices: Record<string, 'device' | 'server'>): Promise<void> {
  const k = await conflictRepo.getConflict(ctx.db, conflictId);
  if (!k || k.state !== 'open') return;
  const c = await contacts.getContact(ctx.db, k.recordId);
  if (!c?.server) return;
  const outcome = mergeFields('contact', k.base ?? {}, k.local, k.server, []);
  const merged = applyChoices(outcome.merged, k.fields, choices);
  delete merged.__version;
  merged.narrative = merged.notes ? richNoteText(merged.notes as RichNote) : '';
  const now = nowIso(ctx);
  const mergedCommandId = newId(ctx);
  await ctx.db.transaction(async (tx) => {
    await outbox.markSuperseded(tx, k.commandId, now);
    await outbox.enqueue(tx, {
      commandId: mergedCommandId,
      type: 'contact.update',
      caseRef: { kind: c.caseKind, id: c.caseId },
      recordId: c.id,
      baseVersion: c.server!.version,
      payload: merged,
      capturedAt: toZonedIso(ctx.clock.now(), ctx.timeZone),
      clockOffsetMs: ctx.clock.offsetMs(),
      now,
    });
    // The worker's choice is audited (Spec, tech §7).
    await conflictRepo.resolveConflict(tx, conflictId, Object.fromEntries(k.fields.map((f) => [f.field, f.action === 'server-wins' ? 'server' : (choices[f.field] ?? 'device')])), now);
    await tx.run(`UPDATE contact SET base = server, version = ?, state = 'queued', updated_at = ? WHERE id = ?`, [c.server!.version, now, c.id]);
    for (const hook of ctx.hooks?.onNoteSubmitted ?? [])
      await hook(tx, ctx, { contactId: c.id, caseKind: c.caseKind, caseId: c.caseId, commandId: mergedCommandId, type: 'contact.update', now });
  });
  ctx.db.touch('conflict', 'outbox', 'contact');
  ctx.requestSync?.('submit');
}
