import type { Sql } from '@/core/db/driver';
import type { CaseKind } from '@/core/api/types';
import * as attachments from '@/core/db/repos/attachments';
import * as brief from '@/core/db/repos/briefcase';
import * as contacts from '@/core/db/repos/contacts';
import type { ErrorDetail } from '@/core/shared';
import { bodyDiagramAccess, type BodyDiagramAccess } from './access';
import { codeLabels, type CodeLabels } from './describe';
import { OWNER_MARKER, VIEW_LABELS, type BodyDiagram, type BodyMarker, type BodyView } from './model';
import { AGE_BANDS, anchorOf, regionsOf, viewsFor, currentOutline } from './outlines';
import * as repo from './repo';
import { isEditable, peopleForDiagram, validate } from './service';

/**
 * What the body diagram screens show, read from the encrypted store (works offline). Plain
 * TypeScript, so the words and rules are tested in Node.
 */

export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'error';

export interface DiagramStatus {
  label: string;
  detail: string;
  tone: Tone;
}

/** The diagram's state in the worker's words (functional spec §6 states; MOB-BODY-08). */
export function diagramStatus(d: Pick<BodyDiagram, 'state' | 'previousId' | 'errors'>, noteOpen: boolean): DiagramStatus {
  switch (d.state) {
    case 'draft':
      if (d.previousId) return { label: 'Correction', detail: 'Not sent yet. Send it when it is finished.', tone: 'info' };
      return noteOpen
        ? { label: 'Draft', detail: 'Saved on this device. It is sent with the visit note.', tone: 'neutral' }
        : { label: 'Not sent', detail: 'The note was sent without this diagram. Send it when it is finished.', tone: 'warning' };
    case 'queued':
      return { label: 'Waiting to send', detail: 'Saved on this device. It is sent after the visit note.', tone: 'info' };
    case 'synced':
      return { label: 'In CCWIS', detail: 'CCWIS has this diagram.', tone: 'success' };
    case 'attention':
      return { label: 'Needs attention', detail: d.errors?.[0]?.message ?? 'CCWIS did not accept this diagram. Fix it and send it again.', tone: 'error' };
    case 'superseded':
      return { label: 'Earlier version', detail: 'Kept as it was. A later version replaced it.', tone: 'neutral' };
  }
}

export interface ChildChoice {
  personId: string;
  name: string;
  detail: string | null;
  diagramId: string | null;
}

export interface NoteDiagramRow {
  diagram: BodyDiagram;
  childName: string;
  status: DiagramStatus;
  summary: string;
}

export interface NoteDiagramsView {
  access: BodyDiagramAccess;
  note: { id: string; caseKind: CaseKind; caseId: string; open: boolean; caseNumber: string | null } | null;
  diagrams: NoteDiagramRow[];
  children: ChildChoice[];
}

export function noteOpen(c: Pick<contacts.ContactRecord, 'state'>): boolean {
  return c.state === 'draft' || c.state === 'attention';
}

function markCount(d: Pick<BodyDiagram, 'noVisibleInjuries' | 'markers'>): string {
  if (d.noVisibleInjuries) return 'No visible injuries observed';
  const n = d.markers.length;
  return n === 0 ? 'No marks yet' : n === 1 ? '1 mark' : `${n} marks`;
}

/** The note's diagrams, newest version of each, and the people on the case to start one for. */
export async function noteDiagramsView(db: Sql, contactId: string, now: number): Promise<NoteDiagramsView> {
  const access = await bodyDiagramAccess(db);
  const c = await contacts.getContact(db, contactId);
  if (!access.read || !c) return { access, note: null, diagrams: [], children: [] };
  const stored = await brief.getCase(db, c.caseKind, c.caseId);
  const people = await peopleForDiagram(db, c.caseKind, c.caseId, now);
  const names = new Map(people.map((p) => [p.personId, p.name]));
  const open = noteOpen(c);
  const latest = await repo.latestForContact(db, contactId);
  const diagrams = latest.map((d) => ({
    diagram: d,
    childName: names.get(d.childPersonId) ?? 'Child not on this device',
    status: diagramStatus(d, open),
    summary: `${markCount(d)}${d.revision > 1 ? ` · Version ${d.revision}` : ''}`,
  }));
  const byChild = new Map(latest.map((d) => [d.childPersonId, d.id]));
  const children = people.map((p) => ({
    personId: p.personId,
    name: p.name,
    detail: [p.age !== null ? `Age ${p.age}` : null, p.roles.length ? p.roles.join(', ') : null].filter(Boolean).join(' · ') || null,
    diagramId: byChild.get(p.personId) ?? null,
  }));
  return {
    access,
    note: { id: c.id, caseKind: c.caseKind, caseId: c.caseId, open, caseNumber: stored?.data.caseNumber ?? null },
    diagrams,
    children,
  };
}

export interface PhotoRow {
  id: string;
  /** Null when the photo is not on this device (for example a photo of an earlier version that was cleaned up). */
  attachment: attachments.Attachment | null;
  label: string;
}

export interface DiagramView {
  access: BodyDiagramAccess;
  diagram: BodyDiagram;
  childName: string;
  noteOpen: boolean;
  editable: boolean;
  status: DiagramStatus;
  labels: CodeLabels;
  views: BodyView[];
  bandLabel: string;
  /** Every version of this diagram, oldest first (MOB-BODY-08). */
  versions: { id: string; revision: number; state: BodyDiagram['state'] }[];
  /** A later version exists; this one is kept read-only. */
  laterVersionId: string | null;
  canCorrect: boolean;
  /** A draft that must be sent on its own (a correction, a fix, or a note sent without it). */
  canSend: boolean;
  canDiscard: boolean;
  /** CCWIS's refusal (attention), or for a diagram being recorded what is still missing. */
  errors: readonly ErrorDetail[];
}

export async function diagramView(db: Sql, diagramId: string, now: number): Promise<DiagramView | null> {
  const access = await bodyDiagramAccess(db);
  const d = await repo.getDiagram(db, diagramId);
  if (!d || !access.read) return null;
  const c = await contacts.getContact(db, d.contactId);
  const open = c ? noteOpen(c) : false;
  const people = await peopleForDiagram(db, d.caseKind, d.caseId, now);
  const laterVersionId = await repo.nextRevisionOf(db, d.id);
  const chain = [...(await repo.history(db, d.id)).reverse(), d];
  for (let next = laterVersionId; next; next = await repo.nextRevisionOf(db, next)) {
    const v = await repo.getDiagram(db, next);
    if (!v) break;
    chain.push(v);
  }
  const versions = chain.map((v) => ({ id: v.id, revision: v.revision, state: v.state }));
  const editable = isEditable(d) && access.record;
  return {
    access,
    diagram: d,
    childName: people.find((p) => p.personId === d.childPersonId)?.name ?? 'Child not on this device',
    noteOpen: open,
    editable,
    status: diagramStatus(d, open),
    labels: await codeLabels(db),
    views: viewsFor(d.ageBand),
    bandLabel: AGE_BANDS.find((b) => b.key === d.ageBand)?.label ?? d.ageBand,
    versions,
    laterVersionId,
    canCorrect: access.record && (d.state === 'queued' || d.state === 'synced') && !laterVersionId,
    canSend: editable && (d.state === 'attention' || d.previousId !== null || !open),
    canDiscard: access.record && d.state === 'draft' && d.version === null && d.commandId === null,
    errors: await problems(db, d, editable),
  };
}

async function problems(db: Sql, d: BodyDiagram, editable: boolean): Promise<ErrorDetail[]> {
  const server = d.state === 'attention' ? (d.errors ?? []) : [];
  const live = editable ? await validate(db, d) : [];
  const seen = new Set(server.map((e) => `${e.field}|${e.message}`));
  return [...server, ...live.filter((e) => !seen.has(`${e.field}|${e.message}`))];
}

/** Errors of one marker, from field names like `markers[2].types`. */
export function markerErrors(errors: readonly ErrorDetail[], index: number): Map<string, string> {
  const out = new Map<string, string>();
  const prefix = `markers[${index}].`;
  for (const e of errors) if (e.field?.startsWith(prefix) && !out.has(e.field.slice(prefix.length))) out.set(e.field.slice(prefix.length), e.message);
  return out;
}

export interface MarkView {
  diagram: DiagramView;
  marker: BodyMarker;
  index: number;
  photos: PhotoRow[];
  /** Photos taken for this mark (owner body-marker) that are not linked yet. */
  unlinked: string[];
  areaChoices: { key: string; label: string }[];
  typeChoices: { key: string; label: string }[];
  errors: Map<string, string>;
}

export async function markView(db: Sql, diagramId: string, markerId: string, now: number): Promise<MarkView | null> {
  const dv = await diagramView(db, diagramId, now);
  if (!dv) return null;
  const index = dv.diagram.markers.findIndex((m) => m.id === markerId);
  if (index < 0) return null;
  const marker = dv.diagram.markers[index]!;
  const photos: PhotoRow[] = [];
  for (const [i, id] of marker.photoIds.entries())
    photos.push({ id, attachment: await attachments.getAttachment(db, id), label: `Photo ${i + 1}` });
  const owned = await attachments.listAttachments(db, OWNER_MARKER, markerId);
  const unlinked = owned.filter((a) => a.kind === 'photo' && !marker.photoIds.includes(a.id)).map((a) => a.id);
  return {
    diagram: dv,
    marker,
    index,
    photos,
    unlinked,
    areaChoices: await areaChoices(db, dv.diagram.ageBand, marker.view, dv.labels),
    typeChoices: await typeChoices(db),
    errors: markerErrors(dv.errors, index),
  };
}

/**
 * Body areas to choose from: the view's regions first, top to bottom (they map to injury-area values,
 * MOB-BODY-04), then the rest of the injury-area table.
 */
export async function areaChoices(db: Sql, band: string, view: BodyView, labels: CodeLabels): Promise<{ key: string; label: string }[]> {
  const table = await brief.getRefData(db, 'injury-area');
  const outline = currentOutline(band, view);
  // Top to bottom, then left to right on the drawing, so the list reads like the outline.
  const at = (k: string) => anchorOf(outline, k) ?? { x: 0.5, y: 1 };
  const onView = regionsOf(outline).sort((a, b) => at(a).y - at(b).y || at(a).x - at(b).x);
  const seen = new Set<string>();
  const out: { key: string; label: string }[] = [];
  for (const k of onView) {
    seen.add(k);
    out.push({ key: k, label: labels.areas.get(k) ?? k });
  }
  for (const v of table?.values ?? []) if (!seen.has(v.key)) out.push({ key: v.key, label: v.label });
  return out;
}

/** Injury types from the injury-characteristic table (MOB-BODY-04). */
export async function typeChoices(db: Sql): Promise<{ key: string; label: string }[]> {
  const table = await brief.getRefData(db, 'injury-characteristic');
  return (table?.values ?? []).map((v) => ({ key: v.key, label: v.label }));
}

export function viewTitle(view: BodyView): string {
  return VIEW_LABELS[view];
}
