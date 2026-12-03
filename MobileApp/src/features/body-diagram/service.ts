import type { Sql } from '@/core/db/driver';
import * as brief from '@/core/db/repos/briefcase';
import * as contacts from '@/core/db/repos/contacts';
import * as attachments from '@/core/db/repos/attachments';
import * as outbox from '@/core/db/repos/outbox';
import type { ErrorDetail } from '@/core/shared';
import { toZonedIso } from '@/core/util/time';
import { newId, nowIso, type NoteSubmitted, type ServiceContext } from '@/services/context';
import { BodyDiagramAccessError, bodyDiagramAccess } from './access';
import { clamp01, roundFraction } from './geometry';
import { bodyDiagramMedia } from './media';
import {
  contactSubjectType,
  INDEX_FIELD_DIAGRAM,
  INDEX_FIELD_MARKER,
  INJURY_DOCUMENT_CATEGORY,
  OWNER_MARKER,
  type BodyDiagram,
  type BodyMarker,
  type BodyView,
} from './model';
import { ageBandFor, ageInYears, anchorOf, currentOutline, getOutline, regionAt } from './outlines';
import { summaryHtml, summaryInputFor } from './pdf';
import * as repo from './repo';
import { BODY_MESSAGES, toDiagramBody, validateDiagram, type DiagramValidationContext } from './schema';

/**
 * Body diagram services (functional specification §5.1; tech §11; MOB-BODY-01..11). One function per
 * worker action; each writes the encrypted store at once (MOB-VIS-03) and, when it queues anything,
 * the outbox in the same transaction. Nothing is sent from here.
 */

export class BodyDiagramError extends Error {
  constructor(
    readonly code:
      | 'NOT_FOUND'
      | 'NOTE_NOT_FOUND'
      | 'NOTE_READ_ONLY'
      | 'READ_ONLY'
      | 'NOT_ON_CASE'
      | 'NO_VISIBLE_INJURIES_SET'
      | 'HAS_MARKERS'
      | 'HAS_PHOTOS'
      | 'PHOTO_NOT_AVAILABLE'
      | 'PHOTO_OWNED'
      | 'SUBMIT_WITH_NOTE'
      | 'NOT_SUBMITTED'
      | 'ALREADY_CORRECTED'
      | 'NOT_RENDERABLE',
  ) {
    super(code);
    this.name = 'BodyDiagramError';
  }
}

/** Thrown from the note-submit hook: the note is not queued until its diagrams are complete (MOB-BODY-08). */
export class BodyDiagramIncompleteError extends Error {
  constructor(readonly diagrams: { diagramId: string; errors: ErrorDetail[] }[]) {
    super(BODY_MESSAGES.summary);
    this.name = 'BodyDiagramIncompleteError';
  }
}

export type SubmitDiagramResult = { ok: true; commandId: string } | { ok: false; errors: ErrorDetail[] };

/** Draft and refused diagrams can be changed; a submitted one only through a correction (MOB-BODY-08). */
export function isEditable(d: Pick<BodyDiagram, 'state'>): boolean {
  return d.state === 'draft' || d.state === 'attention';
}

function noteEditable(c: contacts.ContactRecord): boolean {
  return c.state === 'draft' || c.state === 'attention';
}

async function assertRecord(ctx: ServiceContext): Promise<void> {
  if (!(await bodyDiagramAccess(ctx.db)).record) throw new BodyDiagramAccessError();
}

async function editable(db: Sql, diagramId: string): Promise<BodyDiagram> {
  const d = await repo.getDiagram(db, diagramId);
  if (!d) throw new BodyDiagramError('NOT_FOUND');
  if (!isEditable(d)) throw new BodyDiagramError('READ_ONLY');
  return d;
}

async function editableMarker(db: Sql, markerId: string): Promise<{ d: BodyDiagram; m: BodyMarker }> {
  const found = await repo.getMarker(db, markerId);
  if (!found) throw new BodyDiagramError('NOT_FOUND');
  const d = await editable(db, found.diagramId);
  const { diagramId: _d, ...m } = found;
  return { d, m };
}

// ----- reading ------------------------------------------------------------------------------------

/** People on the case a diagram can be for, youngest first (functional spec §5.1: "a child who is on the case"). */
export async function peopleForDiagram(
  db: Sql,
  kind: BodyDiagram['caseKind'],
  caseId: string,
  now: number,
): Promise<{ personId: string; name: string; birthDate: string | null; age: number | null; roles: readonly string[] }[]> {
  const c = await brief.getCase(db, kind, caseId);
  if (!c) return [];
  return c.data.people
    .map((p) => {
      const birthDate = p.person?.birthDate ?? null;
      return {
        personId: p.personId,
        name: p.person ? `${p.person.givenName} ${p.person.familyName}` : 'Unknown person',
        birthDate,
        age: birthDate ? ageInYears(birthDate, now) : null,
        roles: p.roles,
      };
    })
    .sort((a, b) => (a.age ?? Number.MAX_SAFE_INTEGER) - (b.age ?? Number.MAX_SAFE_INTEGER));
}

/** The newest revision of each diagram of a note. */
export function diagramsForNote(db: Sql, contactId: string): Promise<BodyDiagram[]> {
  return repo.latestForContact(db, contactId);
}

export async function validationContextFor(db: Sql, d: Pick<BodyDiagram, 'caseKind' | 'caseId'>): Promise<DiagramValidationContext> {
  const c = await brief.getCase(db, d.caseKind, d.caseId);
  const areas = await brief.getRefData(db, 'injury-area');
  const kinds = await brief.getRefData(db, 'injury-characteristic');
  return {
    memberIds: new Set(c?.data.people.map((p) => p.personId) ?? []),
    ...(areas ? { injuryAreas: areas.values.map((v) => v.key) } : {}),
    ...(kinds ? { injuryCharacteristics: kinds.values.map((v) => v.key) } : {}),
  };
}

export async function validate(db: Sql, d: BodyDiagram): Promise<ErrorDetail[]> {
  return validateDiagram(toDiagramBody(d), await validationContextFor(db, d));
}

/** Errors of the note's unsent diagrams, for the visit screen to show before it submits the note. */
export async function noteDiagramErrors(db: Sql, contactId: string): Promise<{ diagramId: string; errors: ErrorDetail[] }[]> {
  const out: { diagramId: string; errors: ErrorDetail[] }[] = [];
  for (const d of await repo.latestForContact(db, contactId)) {
    if (d.state !== 'draft' || d.previousId) continue;
    const errors = await validate(db, d);
    if (errors.length) out.push({ diagramId: d.id, errors });
  }
  return out;
}

// ----- recording ----------------------------------------------------------------------------------

/**
 * From an open contact note, the worker picks a child on the case (functional spec §5.1). The outlines
 * offered follow the child's age band (MOB-BODY-02). One diagram per child per note: picking the same
 * child again opens the diagram already started.
 */
export async function startDiagram(ctx: ServiceContext, contactId: string, childPersonId: string): Promise<string> {
  await assertRecord(ctx);
  const note = await contacts.getContact(ctx.db, contactId);
  if (!note) throw new BodyDiagramError('NOTE_NOT_FOUND');
  if (!noteEditable(note)) throw new BodyDiagramError('NOTE_READ_ONLY');
  const c = await brief.getCase(ctx.db, note.caseKind, note.caseId);
  const person = c?.data.people.find((p) => p.personId === childPersonId);
  if (!person) throw new BodyDiagramError('NOT_ON_CASE');
  const existing = (await repo.latestForContact(ctx.db, contactId)).find((d) => d.childPersonId === childPersonId);
  if (existing) return existing.id;
  const id = newId(ctx);
  const now = nowIso(ctx);
  await repo.insertDiagram(ctx.db, {
    id,
    contactId,
    caseKind: note.caseKind,
    caseId: note.caseId,
    childPersonId,
    state: 'draft',
    noVisibleInjuries: false,
    version: null,
    previousId: null,
    revision: 1,
    ageBand: ageBandFor(person.person?.birthDate ?? null, ctx.clock.now()).key,
    renderedAttachmentId: null,
    commandId: null,
    capturedAt: toZonedIso(ctx.clock.now(), ctx.timeZone),
    updatedAt: now,
    submittedAt: null,
    syncedAt: null,
    errors: null,
  });
  ctx.db.touch('body_diagram');
  return id;
}

/**
 * Tap where the injury is (functional spec §5.1): the marker stores fractions of the outline with the
 * outline's id and version (MOB-BODY-03), and the region fills in from the tap (tech §11.1).
 * Observed at is the device clock and observed by the signed-in user (functional spec §5.3).
 */
export async function addMarker(ctx: ServiceContext, diagramId: string, at: { view: BodyView; x: number; y: number }): Promise<string> {
  await assertRecord(ctx);
  const d = await editable(ctx.db, diagramId);
  if (d.noVisibleInjuries) throw new BodyDiagramError('NO_VISIBLE_INJURIES_SET');
  const outline = currentOutline(d.ageBand, at.view);
  const x = roundFraction(at.x);
  const y = roundFraction(at.y);
  const marker: BodyMarker = {
    id: newId(ctx),
    outline: { id: outline.id, version: outline.version },
    view: at.view,
    x,
    y,
    region: regionAt(outline, x, y),
    types: [],
    lengthCm: null,
    widthCm: null,
    colour: null,
    pattern: null,
    count: null,
    description: null,
    childStatement: null,
    caregiverExplanation: null,
    observedAt: toZonedIso(ctx.clock.deviceNow(), ctx.timeZone),
    observedBy: ctx.userId,
    photoIds: [],
  };
  await ctx.db.transaction(async (tx) => {
    await repo.saveMarker(tx, diagramId, marker, nowIso(ctx));
    await repo.updateDiagram(tx, diagramId, { errors: null }, nowIso(ctx));
  });
  ctx.db.touch('body_diagram');
  return marker.id;
}

/** Without precise touch (MOB-BODY-11): pick a view and a body area from a list; the mark goes at the area's centre. */
export async function addMarkerInRegion(ctx: ServiceContext, diagramId: string, view: BodyView, region: string): Promise<string> {
  const d = await repo.getDiagram(ctx.db, diagramId);
  if (!d) throw new BodyDiagramError('NOT_FOUND');
  const outline = currentOutline(d.ageBand, view);
  const anchor = anchorOf(outline, region) ?? { x: 0.5, y: 0.5 };
  const id = await addMarker(ctx, diagramId, { view, ...anchor });
  const m = await repo.getMarker(ctx.db, id);
  if (m && m.region !== region) await updateMarker(ctx, id, { region });
  return id;
}

/**
 * Drag to adjust (functional spec §5.1). The marker keeps the outline it was placed on; the region
 * follows the new position when the new position is inside a region and the worker had not chosen
 * another area by hand.
 */
export async function moveMarker(ctx: ServiceContext, markerId: string, to: { x: number; y: number }): Promise<void> {
  const { d, m } = await editableMarker(ctx.db, markerId);
  const outline = getOutline(m.outline);
  const x = roundFraction(to.x);
  const y = roundFraction(to.y);
  const before = outline ? regionAt(outline, m.x, m.y) : null;
  const after = outline ? regionAt(outline, x, y) : null;
  const followed = m.region === null || m.region === before;
  const region = followed && after ? after : m.region;
  await repo.saveMarker(ctx.db, d.id, { ...m, x, y, region }, nowIso(ctx));
  ctx.db.touch('body_diagram');
}

/** Step sizes for the move buttons, as fractions of the outline (every gesture also has a button, MA11 a). */
export const NUDGE_STEP = 0.01;

export async function nudgeMarker(ctx: ServiceContext, markerId: string, dx: -1 | 0 | 1, dy: -1 | 0 | 1): Promise<void> {
  const found = await repo.getMarker(ctx.db, markerId);
  if (!found) throw new BodyDiagramError('NOT_FOUND');
  await moveMarker(ctx, markerId, { x: clamp01(found.x + dx * NUDGE_STEP), y: clamp01(found.y + dy * NUDGE_STEP) });
}

export type MarkerDetails = Partial<
  Pick<
    BodyMarker,
    'region' | 'types' | 'lengthCm' | 'widthCm' | 'colour' | 'pattern' | 'count' | 'description' | 'childStatement' | 'caregiverExplanation'
  >
>;

/** Region, type, size, colour, shape or pattern, count, description and explanations (MOB-BODY-04, -05). */
export async function updateMarker(ctx: ServiceContext, markerId: string, patch: MarkerDetails): Promise<void> {
  const { d, m } = await editableMarker(ctx.db, markerId);
  const next: BodyMarker = { ...m, ...patch, types: patch.types ? [...new Set(patch.types)] : m.types };
  await repo.saveMarker(ctx.db, d.id, next, nowIso(ctx));
  ctx.db.touch('body_diagram');
}

/**
 * Removes a marker. A marker with photos keeps them: the worker removes or moves the photos first, so
 * no injury photo is left without a marker.
 */
export async function removeMarker(ctx: ServiceContext, markerId: string): Promise<void> {
  const { m } = await editableMarker(ctx.db, markerId);
  if (m.photoIds.length) throw new BodyDiagramError('HAS_PHOTOS');
  await repo.deleteMarker(ctx.db, markerId);
  ctx.db.touch('body_diagram');
}

/** "No visible injuries observed" as an explicit finding (functional spec §5.1). Only on a diagram with no marks. */
export async function setNoVisibleInjuries(ctx: ServiceContext, diagramId: string, value: boolean): Promise<void> {
  await assertRecord(ctx);
  const d = await editable(ctx.db, diagramId);
  if (value && d.markers.length) throw new BodyDiagramError('HAS_MARKERS');
  await repo.updateDiagram(ctx.db, diagramId, { noVisibleInjuries: value, errors: null }, nowIso(ctx));
  ctx.db.touch('body_diagram');
}

/**
 * Links a photo to a marker (MOB-BODY-06; functional spec §5.1 "take or link photos"). A photo taken
 * for the marker is already owned by it. A photo taken on the note and not yet queued moves to the
 * marker and to the restricted injury category, so it is never sent in an ordinary category.
 */
export async function linkPhoto(ctx: ServiceContext, markerId: string, attachmentId: string): Promise<void> {
  const { d, m } = await editableMarker(ctx.db, markerId);
  const a = await attachments.getAttachment(ctx.db, attachmentId);
  if (!a || a.kind !== 'photo' || a.caseKind !== d.caseKind || a.caseId !== d.caseId) throw new BodyDiagramError('PHOTO_NOT_AVAILABLE');
  const ownedHere = a.ownerType === OWNER_MARKER && a.ownerId === markerId;
  const fromNote = a.ownerType === 'contact' && a.ownerId === d.contactId && a.state === 'captured';
  if (!ownedHere && !fromNote) throw new BodyDiagramError('PHOTO_NOT_AVAILABLE');
  const now = nowIso(ctx);
  await ctx.db.transaction(async (tx) => {
    if (!ownedHere)
      await tx.run(`UPDATE attachment SET owner_type = ?, owner_id = ?, category = ?, updated_at = ? WHERE id = ? AND state = 'captured'`, [
        OWNER_MARKER,
        markerId,
        INJURY_DOCUMENT_CATEGORY,
        now,
        attachmentId,
      ]);
    if (!m.photoIds.includes(attachmentId)) await repo.saveMarker(tx, d.id, { ...m, photoIds: [...m.photoIds, attachmentId] }, now);
  });
  ctx.db.touch('body_diagram', 'attachment');
}

/**
 * Unlinks a photo from a marker: a photo the correction copied from the earlier version (that version
 * keeps it). A photo taken for this mark stays with it until the worker deletes it in the photo
 * screen, so no injury photo is left on the device without a mark.
 */
export async function unlinkPhoto(ctx: ServiceContext, markerId: string, attachmentId: string): Promise<void> {
  const { d, m } = await editableMarker(ctx.db, markerId);
  if (!m.photoIds.includes(attachmentId)) return;
  const a = await attachments.getAttachment(ctx.db, attachmentId);
  if (a && a.ownerType === OWNER_MARKER && a.ownerId === markerId) throw new BodyDiagramError('PHOTO_OWNED');
  await repo.saveMarker(ctx.db, d.id, { ...m, photoIds: m.photoIds.filter((p) => p !== attachmentId) }, nowIso(ctx));
  ctx.db.touch('body_diagram');
}

/**
 * Keeps a mark's photo list in step with the photo screen (MOB-BODY-06): a photo taken for the mark
 * (owner body-marker) joins it, and one the worker deleted before it was sent leaves it. Photos of
 * the earlier version stay linked even when their files are no longer on the device.
 */
export async function syncMarkerPhotos(ctx: ServiceContext, markerId: string): Promise<boolean> {
  const found = await repo.getMarker(ctx.db, markerId);
  if (!found) return false;
  const d = await repo.getDiagram(ctx.db, found.diagramId);
  if (!d || !isEditable(d) || !(await bodyDiagramAccess(ctx.db)).record) return false;
  const { diagramId: _d, ...m } = found;
  const owned = (await attachments.listAttachments(ctx.db, OWNER_MARKER, markerId)).filter((a) => a.kind === 'photo').map((a) => a.id);
  const previous = d.previousId ? await repo.getDiagram(ctx.db, d.previousId) : null;
  const earlier = new Set(previous?.markers.flatMap((x) => x.photoIds) ?? []);
  const kept: string[] = [];
  for (const id of m.photoIds) if (earlier.has(id) || (await attachments.getAttachment(ctx.db, id))) kept.push(id);
  for (const id of owned) if (!kept.includes(id)) kept.push(id);
  if (kept.length === m.photoIds.length && kept.every((id, i) => id === m.photoIds[i])) return false;
  await repo.saveMarker(ctx.db, d.id, { ...m, photoIds: kept }, nowIso(ctx));
  ctx.db.touch('body_diagram');
  return true;
}

/** Deletes a diagram never sent. One with photos keeps them until the photos are removed. */
export async function discardDiagram(ctx: ServiceContext, diagramId: string): Promise<void> {
  const d = await repo.getDiagram(ctx.db, diagramId);
  if (!d) return;
  if (d.state !== 'draft' || d.version !== null || d.commandId) throw new BodyDiagramError('READ_ONLY');
  // Photos copied from the earlier version stay with it; photos taken for this draft would be orphaned.
  const previous = d.previousId ? await repo.getDiagram(ctx.db, d.previousId) : null;
  const earlier = new Set(previous?.markers.flatMap((m) => m.photoIds) ?? []);
  if (d.markers.some((m) => m.photoIds.some((p) => !earlier.has(p)))) throw new BodyDiagramError('HAS_PHOTOS');
  await repo.deleteDiagram(ctx.db, diagramId);
  ctx.db.touch('body_diagram');
}

// ----- sending ------------------------------------------------------------------------------------

/**
 * Queues body-diagram.save and, after it, file.attach for each marker photo not yet sent and for the
 * PDF (tech §11.5). Runs inside the caller's transaction.
 */
async function queueSave(
  tx: Sql,
  ctx: ServiceContext,
  d: BodyDiagram,
  noteDependsOn: readonly string[],
  now: string,
): Promise<string> {
  const commandId = newId(ctx);
  const dependsOn = [...noteDependsOn];
  if (d.previousId) {
    const prev = await repo.getDiagram(tx, d.previousId);
    const prevCmd = prev?.commandId ? await outbox.getItem(tx, prev.commandId) : null;
    if (prevCmd && prevCmd.state !== 'applied') dependsOn.push(prevCmd.commandId);
  }
  const capturedAt = toZonedIso(ctx.clock.now(), ctx.timeZone);
  await outbox.enqueue(tx, {
    commandId,
    type: 'body-diagram.save',
    caseRef: { kind: d.caseKind, id: d.caseId },
    recordId: d.id,
    dependsOn,
    baseVersion: null,
    payload: toDiagramBody(d),
    capturedAt,
    clockOffsetMs: ctx.clock.offsetMs(),
    now,
  });
  await repo.updateDiagram(tx, d.id, { state: 'queued', commandId, submittedAt: now, errors: null }, now);
  await queueFiles(tx, ctx, d, commandId, now);
  return commandId;
}

/** Marker photos and the PDF go as documents of the note, in the restricted injury category (MOB-BODY-06, -07). */
async function queueFiles(tx: Sql, ctx: ServiceContext, d: BodyDiagram, diagramCommandId: string, now: string): Promise<void> {
  const media = bodyDiagramMedia();
  const base = {
    caseRef: { kind: d.caseKind, id: d.caseId },
    subjectType: contactSubjectType(d.caseKind),
    subjectId: d.contactId,
    category: INJURY_DOCUMENT_CATEGORY,
    dependsOn: [diagramCommandId],
    now,
  };
  for (const [i, m] of d.markers.entries()) {
    for (const [j, photoId] of m.photoIds.entries()) {
      const a = await attachments.getAttachment(tx, photoId);
      if (!a || !(await needsAttach(tx, a))) continue;
      await media.queueAttach(tx, ctx, {
        ...base,
        attachmentId: photoId,
        title: `Body diagram, mark ${i + 1}, photo ${j + 1}`,
        indexFields: { [INDEX_FIELD_MARKER]: m.id },
      });
    }
  }
  if (d.renderedAttachmentId) {
    const a = await attachments.getAttachment(tx, d.renderedAttachmentId);
    if (a && (await needsAttach(tx, a)))
      await media.queueAttach(tx, ctx, {
        ...base,
        attachmentId: a.id,
        title: pdfTitle(d),
        indexFields: { [INDEX_FIELD_DIAGRAM]: d.id },
      });
  }
}

/** A file not yet queued, or queued but not yet applied (so it follows the diagram's newest command). */
async function needsAttach(tx: Sql, a: attachments.Attachment): Promise<boolean> {
  if (a.state === 'captured') return true;
  if (a.state !== 'attaching') return false;
  const items = await outbox.listForRecord(tx, a.id);
  return !items.some((i) => i.type === 'file.attach' && i.state === 'applied');
}

function pdfTitle(d: Pick<BodyDiagram, 'revision'>): string {
  return d.revision > 1 ? `Body diagram (version ${d.revision})` : 'Body diagram';
}

/** The latest command carrying the note's creation, unless CCWIS already holds the note. */
async function noteDependency(tx: Sql, contactId: string): Promise<string[]> {
  const note = await contacts.getContact(tx, contactId);
  if (!note) throw new BodyDiagramError('NOTE_NOT_FOUND');
  if (note.version !== null) return [];
  const record = (await outbox.listForRecord(tx, contactId)).filter((i) => i.type === 'contact.record' && i.state !== 'superseded').pop();
  if (!record) throw new BodyDiagramError('SUBMIT_WITH_NOTE');
  return record.state === 'applied' ? [] : [record.commandId];
}

/**
 * The note-submit hook (FeatureModule.onNoteSubmitted, inside the note's submit transaction). The
 * note's first diagrams queue with it and become read-only (MOB-BODY-08; tech §11.5 "dependsOn the
 * note"). When a refused note is fixed and resent as a new command, diagrams still waiting for the
 * old command follow the new one. An incomplete diagram stops the submit, so nothing half-done is sent.
 */
export async function onNoteSubmitted(tx: Sql, ctx: ServiceContext, e: NoteSubmitted): Promise<void> {
  const diagrams = await repo.latestForContact(tx, e.contactId);
  if (!diagrams.length) return;
  const noteDeps = e.type === 'contact.record' ? [e.commandId] : [];
  const incomplete: { diagramId: string; errors: ErrorDetail[] }[] = [];
  for (const d of diagrams) {
    if (d.state === 'draft' && !d.previousId) {
      const errors = await validate(tx, d);
      if (errors.length) incomplete.push({ diagramId: d.id, errors });
    }
  }
  if (incomplete.length) throw new BodyDiagramIncompleteError(incomplete);
  for (const d of await repo.listForContact(tx, e.contactId)) {
    if (d.state === 'draft' && !d.previousId) {
      await queueSave(tx, ctx, d, noteDeps, e.now);
      continue;
    }
    if (d.state === 'queued' && d.version === null && !d.previousId && e.type === 'contact.record' && d.commandId) {
      const cmd = await outbox.getItem(tx, d.commandId);
      if (!cmd || cmd.state !== 'queued' || cmd.dependsOn.includes(e.commandId)) continue;
      // Re-point: the waiting command named the refused note command, which is now superseded.
      await outbox.markSuperseded(tx, cmd.commandId, e.now);
      await queueSave(tx, ctx, d, noteDeps, e.now);
    }
  }
}

/**
 * Sends a diagram on its own: the fix of a refused one, a correction, or a first diagram whose note
 * went without it. A first diagram on a note still being written goes with the note instead.
 */
export async function submitDiagram(ctx: ServiceContext, diagramId: string): Promise<SubmitDiagramResult> {
  await assertRecord(ctx);
  const d = await editable(ctx.db, diagramId);
  const note = await contacts.getContact(ctx.db, d.contactId);
  if (!note) throw new BodyDiagramError('NOTE_NOT_FOUND');
  if (d.state === 'draft' && !d.previousId && noteEditable(note)) throw new BodyDiagramError('SUBMIT_WITH_NOTE');
  const errors = await validate(ctx.db, d);
  const now = nowIso(ctx);
  if (errors.length) {
    await repo.updateDiagram(ctx.db, d.id, { errors }, now);
    ctx.db.touch('body_diagram');
    return { ok: false, errors };
  }
  const commandId = await ctx.db.transaction(async (tx) => {
    for (const prev of await outbox.listForRecord(tx, d.id))
      if (prev.state === 'attention' || prev.state === 'queued') await outbox.markSuperseded(tx, prev.commandId, now);
    const id = await queueSave(tx, ctx, d, await noteDependency(tx, d.contactId), now);
    // A correction already waiting on the refused version now waits on this command.
    const nextId = await repo.nextRevisionOf(tx, d.id);
    const next = nextId ? await repo.getDiagram(tx, nextId) : null;
    if (next?.state === 'queued' && next.commandId) {
      const cmd = await outbox.getItem(tx, next.commandId);
      if (cmd?.state === 'queued') {
        await outbox.markSuperseded(tx, cmd.commandId, now);
        await queueSave(tx, ctx, next, [], now);
      }
    }
    return id;
  });
  ctx.db.touch('body_diagram', 'outbox', 'attachment');
  ctx.requestSync?.('submit');
  return { ok: true, commandId };
}

/**
 * After the note is submitted, a change is a new version that keeps the earlier one (MOB-BODY-08,
 * tech §7). The new version starts as a copy, with new marker ids and the same photos.
 */
export async function startCorrection(ctx: ServiceContext, diagramId: string): Promise<string> {
  await assertRecord(ctx);
  const d = await repo.getDiagram(ctx.db, diagramId);
  if (!d) throw new BodyDiagramError('NOT_FOUND');
  if (d.state !== 'queued' && d.state !== 'synced') throw new BodyDiagramError('NOT_SUBMITTED');
  const existing = await repo.nextRevisionOf(ctx.db, diagramId);
  if (existing) {
    const next = await repo.getDiagram(ctx.db, existing);
    if (next && isEditable(next)) return next.id;
    throw new BodyDiagramError('ALREADY_CORRECTED');
  }
  const id = newId(ctx);
  const now = nowIso(ctx);
  await ctx.db.transaction(async (tx) => {
    await repo.insertDiagram(tx, {
      ...d,
      id,
      state: 'draft',
      version: null,
      previousId: d.id,
      revision: d.revision + 1,
      renderedAttachmentId: null,
      commandId: null,
      capturedAt: toZonedIso(ctx.clock.now(), ctx.timeZone),
      updatedAt: now,
      submittedAt: null,
      syncedAt: null,
      errors: null,
    });
    for (const m of d.markers) await repo.saveMarker(tx, id, { ...m, id: newId(ctx) }, now);
  });
  ctx.db.touch('body_diagram');
  return id;
}

// ----- PDF (MOB-BODY-07) ----------------------------------------------------------------------------

/** Turns the summary HTML into PDF bytes (expo-print on the device). */
export type PdfRenderer = (html: string) => Promise<Uint8Array>;

/**
 * Renders the submitted diagram to a PDF and queues it as a document after the diagram, so CCWIS
 * shows it before a web viewer exists (MOB-BODY-07, tech §11.4). Runs once per diagram version; the
 * structured data stays the record of truth, so a failure here loses nothing.
 */
export async function renderPdf(ctx: ServiceContext, diagramId: string, render: PdfRenderer): Promise<string> {
  const d = await repo.getDiagram(ctx.db, diagramId);
  if (!d) throw new BodyDiagramError('NOT_FOUND');
  if (d.state !== 'queued' && d.state !== 'synced') throw new BodyDiagramError('NOT_RENDERABLE');
  if (d.renderedAttachmentId) return d.renderedAttachmentId;
  const bytes = await render(summaryHtml(await summaryInputFor(ctx.db, d, { workerName: ctx.userName, timeZone: ctx.timeZone })));
  const media = bodyDiagramMedia();
  const { attachmentId } = await media.storeFile(ctx, {
    caseRef: { kind: d.caseKind, id: d.caseId },
    owner: { type: 'body-diagram', id: d.id },
    kind: 'pdf',
    category: INJURY_DOCUMENT_CATEGORY,
    title: pdfTitle(d),
    fileName: `body-diagram-${d.revision}.pdf`,
    contentType: 'application/pdf',
    bytes,
  });
  const now = nowIso(ctx);
  await ctx.db.transaction(async (tx) => {
    const fresh = await repo.getDiagram(tx, d.id);
    if (!fresh) return;
    await repo.updateDiagram(tx, d.id, { renderedAttachmentId: attachmentId }, now);
    const cmd = fresh.commandId ? await outbox.getItem(tx, fresh.commandId) : null;
    await media.queueAttach(tx, ctx, {
      attachmentId,
      caseRef: { kind: d.caseKind, id: d.caseId },
      subjectType: contactSubjectType(d.caseKind),
      subjectId: d.contactId,
      category: INJURY_DOCUMENT_CATEGORY,
      title: pdfTitle(d),
      indexFields: { [INDEX_FIELD_DIAGRAM]: d.id },
      dependsOn: cmd && cmd.state !== 'applied' ? [cmd.commandId] : [],
      now,
    });
  });
  ctx.db.touch('body_diagram', 'attachment', 'outbox');
  ctx.requestSync?.('submit');
  return attachmentId;
}
