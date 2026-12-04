import { createHash } from 'node:crypto';
import { StandInServer } from '../../../test/stand-in-ccwis/src/server';
import { bodyDiagrams } from '../../../test/stand-in-ccwis/src/features/body-diagram';
import { createDevice, sw, type TestDevice } from '../../../test/device';
import * as attachments from '@/core/db/repos/attachments';
import * as contacts from '@/core/db/repos/contacts';
import * as outbox from '@/core/db/repos/outbox';
import { setMetaJson } from '@/core/db/repos/meta';
import { textToRichNote, type ContactDraft } from '@/core/domain/contact-note-rules';
import { toZonedIso } from '@/core/util/time';
import * as visits from '@/services/contacts';
import { newId } from '@/services/context';
import { accessFrom, BodyDiagramAccessError } from './access';
import { codeLabels, describeDiagram, markerTitle } from './describe';
import { setBodyDiagramMedia, type AttachRequest, type BodyDiagramMedia } from './media';
import { INJURY_CATEGORY_PERMISSION, INJURY_DOCUMENT_CATEGORY, OWNER_MARKER } from './model';
import { regionAt, regionsOf, currentOutline } from './outlines';
import { MAX_ATTEMPTS, startPdfWorker } from './pdf-worker';
import * as repo from './repo';
import * as body from './service';
import { BODY_MESSAGES } from './schema';
import { bodyDiagramTasks } from './tasks';
import { diagramView, markView, noteDiagramsView } from './view-model';

const MIN = 60_000;

/**
 * Stand-in for the media feature's API (src/features/media/api.ts, built in parallel): file.attach
 * per API contract §8.2 with the attachment id as record id, superseding an earlier unsent one.
 */
function fakeMedia(): BodyDiagramMedia & { attaches: AttachRequest[]; stored: Uint8Array[] } {
  const attaches: AttachRequest[] = [];
  const stored: Uint8Array[] = [];
  return {
    attaches,
    stored,
    async queueAttach(tx, ctx, req) {
      const a = (await attachments.getAttachment(tx, req.attachmentId))!;
      for (const prev of await outbox.listForRecord(tx, a.id))
        if (prev.type === 'file.attach' && prev.state === 'queued') await outbox.markSuperseded(tx, prev.commandId, req.now);
      const commandId = newId(ctx);
      await outbox.enqueue(tx, {
        commandId,
        type: 'file.attach',
        caseRef: req.caseRef,
        recordId: a.id,
        dependsOn: req.dependsOn ?? [],
        payload: {
          subjectType: req.subjectType,
          subjectId: req.subjectId,
          category: req.category,
          title: req.title,
          fileName: a.fileName,
          contentType: a.contentType,
          sizeBytes: a.sizeBytes,
          sha256: a.sha256,
          ...(req.indexFields ? { indexFields: req.indexFields } : {}),
        },
        capturedAt: toZonedIso(ctx.clock.now(), ctx.timeZone),
        clockOffsetMs: 0,
        media: true,
        now: req.now,
      });
      await attachments.updateAttachment(tx, a.id, { state: 'attaching' }, req.now);
      attaches.push(req);
      return commandId;
    },
    async storeFile(ctx, req) {
      const id = newId(ctx);
      stored.push(req.bytes);
      await insertFile(ctx.db, id, { ...req.caseRef }, req.owner, 'pdf', req.category, req.contentType, req.bytes, ctx.clock.now());
      return { attachmentId: id };
    },
  };
}

async function insertFile(
  db: TestDevice['db'],
  id: string,
  caseRef: { kind: 'cps' | 'service'; id: string },
  owner: { type: string; id: string },
  kind: attachments.AttachmentKind,
  category: string,
  contentType: string,
  bytes: Uint8Array,
  now: number,
) {
  const at = new Date(now).toISOString();
  await attachments.insertAttachment(db, {
    id,
    caseKind: caseRef.kind,
    caseId: caseRef.id,
    ownerType: owner.type,
    ownerId: owner.id,
    kind,
    category,
    title: 'Photo',
    fileName: `${id}.${kind === 'pdf' ? 'pdf' : 'jpg'}`,
    contentType,
    sizeBytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    vaultPath: `${id}.bin`,
    wrappedKey: 'test',
    previewPath: null,
    documentId: null,
    uploadUrl: null,
    uploadExpiresAt: null,
    state: 'captured',
    holdForBandwidth: false,
    capturedAt: at,
    updatedAt: at,
  });
}

function calder(server: StandInServer) {
  const c = server.state.cases.find((x) => x.kind === 'cps' && x.caseLabel === 'Calder family')!;
  const person = (given: string) => c.people.find((p) => p.person?.givenName === given)!.personId;
  return { c, mia: person('Mia'), noah: person('Noah'), dana: person('Dana') };
}

function homeVisit(dev: TestDevice, participant: string, subject: string): ContactDraft {
  const now = dev.clock.now();
  return {
    type: 'home-visit',
    purposes: ['cps'],
    occurredAt: new Date(now - 60 * MIN).toISOString(),
    endedAt: new Date(now - 30 * MIN).toISOString(),
    location: '',
    locationCode: 'family-home',
    direction: 'initiated',
    completed: true,
    participantPersonIds: [participant],
    subjectPersonIds: [subject],
    otherPersons: [],
    childSeenAlone: true,
    inResidence: null,
    travelMinutes: 15,
    notes: textToRichNote('Saw the child at home.'),
  };
}

describe('child body diagram against the stand-in CCWIS', () => {
  let server: StandInServer;
  let dev: TestDevice;
  let media: ReturnType<typeof fakeMedia>;
  let k: ReturnType<typeof calder>;
  let noteId: string;

  beforeEach(async () => {
    server = new StandInServer();
    dev = await createDevice(server);
    await dev.engine.syncNow('sign-in');
    media = fakeMedia();
    setBodyDiagramMedia(media);
    k = calder(server);
    noteId = await visits.newVisit(dev.ctx, 'cps', k.c.id);
    await visits.saveDraft(dev.ctx, noteId, homeVisit(dev, k.dana, k.mia));
  });

  afterEach(() => {
    dev.engine.stop();
    setBodyDiagramMedia(null);
  });

  /** A complete bruise on the front of the left arm (the example marker of tech §11.3). */
  async function bruise(diagramId: string): Promise<string> {
    const id = await body.addMarker(dev.ctx, diagramId, { view: 'front', x: 0.73, y: 0.35 });
    await body.updateMarker(dev.ctx, id, {
      types: ['bruise'],
      lengthCm: 3,
      widthCm: 1.5,
      colour: 'purple-blue',
      pattern: 'oval',
      count: 2,
      description: 'Two oval bruises on the upper arm.',
      childStatement: 'I fell off the swing.',
      caregiverExplanation: 'Says the child fell at the park.',
    });
    return id;
  }

  it('MOB-BODY-03..05 records marks on the note and sends the diagram after the note (tech §11.5)', async () => {
    const diagramId = await body.startDiagram(dev.ctx, noteId, k.mia);
    const markerId = await bruise(diagramId);
    const d = (await repo.getDiagram(dev.db, diagramId))!;
    const m = d.markers[0]!;
    expect(m.region).toBe('arms');
    expect(m.outline).toEqual({ id: 'child-all-front', version: 1 });
    expect([m.x, m.y]).toEqual([0.73, 0.35]);
    expect(m.observedBy).toBe(dev.ctx.userId);
    expect(m.observedAt).toMatch(/-0[56]:00$/);
    expect(d.ageBand).toBe('all');

    const r = await visits.submitVisit(dev.ctx, noteId);
    expect(r.ok).toBe(true);
    const queued = (await repo.getDiagram(dev.db, diagramId))!;
    expect(queued.state).toBe('queued');
    const cmd = (await outbox.getItem(dev.db, queued.commandId!))!;
    expect(cmd.type).toBe('body-diagram.save');
    expect(cmd.dependsOn).toEqual([r.ok ? r.commandId : '']);
    expect(cmd.priority).toBe(outbox.PRIORITY.diagram);
    // Read-only once the note is submitted (MOB-BODY-08).
    await expect(body.updateMarker(dev.ctx, markerId, { count: 3 })).rejects.toThrow('READ_ONLY');
    await expect(body.addMarker(dev.ctx, diagramId, { view: 'back', x: 0.5, y: 0.3 })).rejects.toThrow('READ_ONLY');

    await dev.engine.syncNow('submit');
    const synced = (await repo.getDiagram(dev.db, diagramId))!;
    expect(synced.state).toBe('synced');
    expect(synced.version).toBe(0);
    const held = bodyDiagrams(server.state)[diagramId]!;
    expect(held).toMatchObject({
      contactId: noteId,
      childPersonId: k.mia,
      previousId: null,
      noVisibleInjuries: false,
      caseId: k.c.id,
      deviceId: dev.deviceId,
    });
    expect(held.markers[0]).toMatchObject({
      id: markerId,
      outline: { id: 'child-all-front', version: 1 },
      view: 'front',
      x: 0.73,
      y: 0.35,
      region: 'arms',
      types: ['bruise'],
      lengthCm: 3,
      widthCm: 1.5,
      colour: 'purple-blue',
      pattern: 'oval',
      count: 2,
      childStatement: 'I fell off the swing.',
    });
    expect((await outbox.counts(dev.db)).unsent).toBe(0);
  });

  it('MOB-BODY-08 an unfinished diagram stops the note from being submitted, and says what is missing', async () => {
    const diagramId = await body.startDiagram(dev.ctx, noteId, k.mia);
    await body.addMarker(dev.ctx, diagramId, { view: 'front', x: 0.73, y: 0.35 });
    const errors = await body.noteDiagramErrors(dev.db, noteId);
    expect(errors).toEqual([{ diagramId, errors: [{ field: 'markers[0].types', code: 'INVALID', message: BODY_MESSAGES.types }] }]);
    await expect(visits.submitVisit(dev.ctx, noteId)).rejects.toBeInstanceOf(body.BodyDiagramIncompleteError);
    expect((await contacts.getContact(dev.db, noteId))!.state).toBe('draft');
    expect((await outbox.counts(dev.db)).unsent).toBe(0);
    expect((await repo.getDiagram(dev.db, diagramId))!.state).toBe('draft');
  });

  it('records "No visible injuries observed" as an explicit finding, and refuses an empty diagram', async () => {
    const diagramId = await body.startDiagram(dev.ctx, noteId, k.mia);
    expect((await body.noteDiagramErrors(dev.db, noteId))[0]!.errors).toEqual([{ field: 'markers', code: 'REQUIRED', message: BODY_MESSAGES.empty }]);
    await body.setNoVisibleInjuries(dev.ctx, diagramId, true);
    await expect(body.addMarker(dev.ctx, diagramId, { view: 'front', x: 0.5, y: 0.3 })).rejects.toThrow('NO_VISIBLE_INJURIES_SET');
    expect(await body.noteDiagramErrors(dev.db, noteId)).toEqual([]);
    expect((await visits.submitVisit(dev.ctx, noteId)).ok).toBe(true);
    await dev.engine.syncNow('submit');
    expect(bodyDiagrams(server.state)[diagramId]).toMatchObject({ noVisibleInjuries: true, markers: [] });
  });

  it('keeps one diagram per child on a note and refuses a person who is not on the case', async () => {
    const a = await body.startDiagram(dev.ctx, noteId, k.mia);
    expect(await body.startDiagram(dev.ctx, noteId, k.mia)).toBe(a);
    const b = await body.startDiagram(dev.ctx, noteId, k.noah);
    expect(b).not.toBe(a);
    await expect(body.startDiagram(dev.ctx, noteId, newId(dev.ctx))).rejects.toThrow('NOT_ON_CASE');
    const people = await body.peopleForDiagram(dev.db, 'cps', k.c.id, dev.clock.now());
    expect(people.map((p) => p.name).slice(0, 2)).toEqual(['Noah Calder', 'Mia Calder']);
  });

  it('MOB-BODY-08 a correction after submit is a new version; CCWIS keeps the earlier one', async () => {
    const v1 = await body.startDiagram(dev.ctx, noteId, k.mia);
    await bruise(v1);
    await visits.submitVisit(dev.ctx, noteId);
    await dev.engine.syncNow('submit');

    const v2 = await body.startCorrection(dev.ctx, v1);
    expect(await body.startCorrection(dev.ctx, v1)).toBe(v2);
    const draft = (await repo.getDiagram(dev.db, v2))!;
    expect(draft).toMatchObject({ revision: 2, previousId: v1, state: 'draft' });
    const original = (await repo.getDiagram(dev.db, v1))!;
    expect(draft.markers[0]!.id).not.toBe(original.markers[0]!.id);
    await body.updateMarker(dev.ctx, draft.markers[0]!.id, { count: 3 });
    const sent = await body.submitDiagram(dev.ctx, v2);
    expect(sent.ok).toBe(true);
    await dev.engine.syncNow('submit');

    expect((await repo.getDiagram(dev.db, v1))!.state).toBe('superseded');
    expect((await repo.getDiagram(dev.db, v2))!.state).toBe('synced');
    expect((await repo.history(dev.db, v2)).map((d) => d.id)).toEqual([v1]);
    expect((await body.diagramsForNote(dev.db, noteId)).map((d) => d.id)).toEqual([v2]);
    const held = bodyDiagrams(server.state);
    expect(held[v1]!.markers[0]!.count).toBe(2);
    expect(held[v2]).toMatchObject({ previousId: v1 });
    expect(held[v2]!.markers[0]!.count).toBe(3);
    await expect(body.startCorrection(dev.ctx, v1)).rejects.toThrow('NOT_SUBMITTED');
  });

  it('follows the note when CCWIS refuses the note and the fixed note is sent as a new command', async () => {
    const diagramId = await body.startDiagram(dev.ctx, noteId, k.mia);
    await bruise(diagramId);
    await sw(server, '/switches', { refuseNextNote: true });
    const first = await visits.submitVisit(dev.ctx, noteId);
    await dev.engine.syncNow('submit');
    expect((await contacts.getContact(dev.db, noteId))!.state).toBe('attention');
    const waiting = (await repo.getDiagram(dev.db, diagramId))!;
    expect(waiting.state).toBe('queued');
    expect((await outbox.getItem(dev.db, waiting.commandId!))!.state).toBe('queued');
    expect(bodyDiagrams(server.state)[diagramId]).toBeUndefined();

    const again = await visits.submitVisit(dev.ctx, noteId);
    expect(again.ok && first.ok && again.commandId !== first.commandId).toBe(true);
    const repointed = (await repo.getDiagram(dev.db, diagramId))!;
    expect(repointed.commandId).not.toBe(waiting.commandId);
    expect((await outbox.getItem(dev.db, waiting.commandId!))!.state).toBe('superseded');
    expect((await outbox.getItem(dev.db, repointed.commandId!))!.dependsOn).toEqual([again.ok ? again.commandId : '']);
    await dev.engine.syncNow('submit');
    expect((await repo.getDiagram(dev.db, diagramId))!.state).toBe('synced');
    expect(bodyDiagrams(server.state)[diagramId]).toBeDefined();
  });

  it('MOB-BODY-04 a region CCWIS no longer offers goes to Needs attention; the fix is sent as a new command', async () => {
    const diagramId = await body.startDiagram(dev.ctx, noteId, k.mia);
    const markerId = await bruise(diagramId);
    const table = server.state.referenceData.find((t) => t.key === 'injury-area')! as { values: readonly { key: string; label: string }[] };
    const saved = table.values;
    table.values = saved.filter((v) => v.key !== 'arms');
    await visits.submitVisit(dev.ctx, noteId);
    await dev.engine.syncNow('submit');
    const refused = (await repo.getDiagram(dev.db, diagramId))!;
    expect(refused.state).toBe('attention');
    expect(refused.errors).toEqual([{ field: 'markers[0].region', code: 'UNKNOWN_CODE', message: 'Choose a current value; "arms" is not one.' }]);
    expect(body.isEditable(refused)).toBe(true);

    await body.updateMarker(dev.ctx, markerId, { region: 'multiple-areas' });
    const fixed = await body.submitDiagram(dev.ctx, diagramId);
    expect(fixed.ok).toBe(true);
    expect((await outbox.getItem(dev.db, refused.commandId!))!.state).toBe('superseded');
    await dev.engine.syncNow('submit');
    expect((await repo.getDiagram(dev.db, diagramId))!.state).toBe('synced');
    expect(bodyDiagrams(server.state)[diagramId]!.markers[0]!.region).toBe('multiple-areas');
    table.values = saved;
  });

  it('MOB-BODY-06 sends marker photos as documents of the note in the restricted category, after the diagram', async () => {
    const diagramId = await body.startDiagram(dev.ctx, noteId, k.mia);
    const markerId = await bruise(diagramId);
    const caseRef = { kind: 'cps' as const, id: k.c.id };
    const taken = newId(dev.ctx);
    await insertFile(dev.db, taken, caseRef, { type: OWNER_MARKER, id: markerId }, 'photo', INJURY_DOCUMENT_CATEGORY, 'image/jpeg', new Uint8Array([1, 2, 3]), dev.clock.now());
    const fromNote = newId(dev.ctx);
    await insertFile(dev.db, fromNote, caseRef, { type: 'contact', id: noteId }, 'photo', 'case-records', 'image/jpeg', new Uint8Array([4, 5, 6]), dev.clock.now());
    await body.linkPhoto(dev.ctx, markerId, taken);
    await body.linkPhoto(dev.ctx, markerId, fromNote);
    const moved = (await attachments.getAttachment(dev.db, fromNote))!;
    expect([moved.ownerType, moved.ownerId, moved.category]).toEqual([OWNER_MARKER, markerId, INJURY_DOCUMENT_CATEGORY]);
    await expect(body.removeMarker(dev.ctx, markerId)).rejects.toThrow('HAS_PHOTOS');
    await expect(body.discardDiagram(dev.ctx, diagramId)).rejects.toThrow('HAS_PHOTOS');

    await visits.submitVisit(dev.ctx, noteId);
    const d = (await repo.getDiagram(dev.db, diagramId))!;
    expect(d.markers[0]!.photoIds).toEqual([taken, fromNote]);
    expect(media.attaches.map((a) => ({ ...a, now: undefined }))).toEqual(
      [taken, fromNote].map((id, j) => ({
        attachmentId: id,
        caseRef,
        subjectType: 'investigation.contact',
        subjectId: noteId,
        category: INJURY_DOCUMENT_CATEGORY,
        title: `Body diagram, mark 1, photo ${j + 1}`,
        indexFields: { 'marker-id': markerId },
        dependsOn: [d.commandId],
        now: undefined,
      })),
    );
    await dev.engine.syncNow('submit');
    const docs = Object.values(server.state.documents).filter((doc) => doc.subjectId === noteId);
    expect(docs.map((doc) => [doc.id, doc.category, doc.subjectType]).sort()).toEqual(
      [[taken, INJURY_DOCUMENT_CATEGORY, 'investigation.contact'], [fromNote, INJURY_DOCUMENT_CATEGORY, 'investigation.contact']].sort(),
    );
  });

  it('MOB-BODY-07 renders the PDF summary once and queues it as a document after the diagram', async () => {
    const diagramId = await body.startDiagram(dev.ctx, noteId, k.mia);
    await bruise(diagramId);
    await expect(body.renderPdf(dev.ctx, diagramId, async () => new Uint8Array())).rejects.toThrow('NOT_RENDERABLE');
    await visits.submitVisit(dev.ctx, noteId);
    let html = '';
    const pdf = await body.renderPdf(dev.ctx, diagramId, async (h) => {
      html = h;
      return new TextEncoder().encode('%PDF-1.7 test');
    });
    expect(await body.renderPdf(dev.ctx, diagramId, async () => new Uint8Array())).toBe(pdf);
    expect(media.stored).toHaveLength(1);
    expect(html).toContain('Mia Calder');
    expect(html).toContain(k.c.caseNumber);
    expect(html).toContain('Bruise');
    expect(html).toContain('I fell off the swing.');
    const d = (await repo.getDiagram(dev.db, diagramId))!;
    expect(d.renderedAttachmentId).toBe(pdf);
    expect(media.attaches.at(-1)).toMatchObject({ attachmentId: pdf, indexFields: { 'body-diagram-id': diagramId }, dependsOn: [d.commandId], title: 'Body diagram' });
    await dev.engine.syncNow('submit');
    expect(server.state.documents[pdf]).toMatchObject({ category: INJURY_DOCUMENT_CATEGORY, contentType: 'application/pdf', subjectId: noteId });
  });

  it('MOB-BODY-10 only users holding the restricted category record diagrams; CCWIS refuses the rest', async () => {
    expect(accessFrom({ [INJURY_CATEGORY_PERMISSION]: 'read' })).toEqual({ read: true, record: false });
    expect(accessFrom({})).toEqual({ read: false, record: false });
    expect(accessFrom({ [INJURY_CATEGORY_PERMISSION]: 'full' })).toEqual({ read: true, record: true });

    const diagramId = await body.startDiagram(dev.ctx, noteId, k.mia);
    await bruise(diagramId);
    server.user('worker1').permissions[INJURY_CATEGORY_PERMISSION] = 'read';
    await visits.submitVisit(dev.ctx, noteId);
    await dev.engine.syncNow('submit');
    const refused = (await repo.getDiagram(dev.db, diagramId))!;
    expect(refused.state).toBe('attention');
    expect(refused.errors).toEqual([{ code: 'FORBIDDEN', message: 'You do not have access to body diagrams.' }]);

    await setMetaJson(dev.db, 'permissions', { [INJURY_CATEGORY_PERMISSION]: 'read' });
    const other = await visits.newVisit(dev.ctx, 'cps', k.c.id);
    await expect(body.startDiagram(dev.ctx, other, k.mia)).rejects.toBeInstanceOf(BodyDiagramAccessError);
  });

  it('MOB-BODY-11 adds a mark by choosing an area, moves it with buttons, and lists every mark as text', async () => {
    const diagramId = await body.startDiagram(dev.ctx, noteId, k.mia);
    const id = await body.addMarkerInRegion(dev.ctx, diagramId, 'back', 'buttocks');
    let m = (await repo.getMarker(dev.db, id))!;
    expect(m.region).toBe('buttocks');
    expect(regionAt(currentOutline('all', 'back'), m.x, m.y)).toBe('buttocks');
    const before = { x: m.x, y: m.y };
    await body.nudgeMarker(dev.ctx, id, 1, -1);
    m = (await repo.getMarker(dev.db, id))!;
    expect(m.x).toBeCloseTo(before.x + body.NUDGE_STEP, 4);
    expect(m.y).toBeCloseTo(before.y - body.NUDGE_STEP, 4);
    await body.updateMarker(dev.ctx, id, { types: ['welt', 'bruise'], lengthCm: 4, count: 1, description: 'Linear marks.' });

    const labels = await codeLabels(dev.db);
    const d = (await repo.getDiagram(dev.db, diagramId))!;
    expect(markerTitle(d.markers[0]!, 0, labels)).toBe('1. Buttocks (Back): Welt, Bruise, 4 cm long');
    expect(describeDiagram(d, labels)).toEqual(['Mark 1. Buttocks, back view. Welt, Bruise. 4 cm long. count 1. seen: Linear marks. 0 photos.']);
  });

  it('drag follows the region under the mark unless the worker chose the area by hand', async () => {
    const diagramId = await body.startDiagram(dev.ctx, noteId, k.mia);
    const id = await body.addMarker(dev.ctx, diagramId, { view: 'front', x: 0.5, y: 0.28 });
    expect((await repo.getMarker(dev.db, id))!.region).toBe('chest');
    await body.moveMarker(dev.ctx, id, { x: 0.5, y: 0.45 });
    expect((await repo.getMarker(dev.db, id))!.region).toBe('abdomen');
    await body.updateMarker(dev.ctx, id, { region: 'multiple-areas' });
    await body.moveMarker(dev.ctx, id, { x: 0.5, y: 0.28 });
    const m = (await repo.getMarker(dev.db, id))!;
    expect([m.region, m.y]).toEqual(['multiple-areas', 0.28]);
    await body.moveMarker(dev.ctx, id, { x: 1.4, y: -2 });
    const clamped = (await repo.getMarker(dev.db, id))!;
    expect([clamped.x, clamped.y]).toEqual([1, 0]);
  });

  it('discards a draft diagram, and refuses to start one on a note that is already submitted', async () => {
    const diagramId = await body.startDiagram(dev.ctx, noteId, k.noah);
    await body.addMarker(dev.ctx, diagramId, { view: 'front', x: 0.5, y: 0.28 });
    await body.discardDiagram(dev.ctx, diagramId);
    expect(await repo.getDiagram(dev.db, diagramId)).toBeNull();
    expect(await repo.listMarkers(dev.db, diagramId)).toEqual([]);
    await visits.submitVisit(dev.ctx, noteId);
    await expect(body.startDiagram(dev.ctx, noteId, k.mia)).rejects.toThrow('NOTE_READ_ONLY');
  });
  it('screens: the note lists its diagrams and the people to start one for; the diagram says what is still needed', async () => {
    const now = dev.clock.now();
    let note = await noteDiagramsView(dev.db, noteId, now);
    expect(note.access).toEqual({ read: true, record: true });
    expect(note.note).toMatchObject({ id: noteId, open: true, caseNumber: k.c.caseNumber });
    expect(note.diagrams).toEqual([]);
    const ages = note.children.map((c) => c.name);
    expect(ages.indexOf('Noah Calder')).toBeLessThan(ages.indexOf('Mia Calder'));
    expect(ages.indexOf('Mia Calder')).toBeLessThan(ages.indexOf('Dana Calder'));

    const diagramId = await body.startDiagram(dev.ctx, noteId, k.mia);
    note = await noteDiagramsView(dev.db, noteId, now);
    expect(note.diagrams.map((r) => [r.childName, r.status.label, r.summary])).toEqual([['Mia Calder', 'Draft', 'No marks yet']]);
    expect(note.children.find((c) => c.personId === k.mia)!.diagramId).toBe(diagramId);

    let v = (await diagramView(dev.db, diagramId, now))!;
    expect(v).toMatchObject({ childName: 'Mia Calder', editable: true, canSend: false, canCorrect: false, canDiscard: true, bandLabel: 'Child' });
    expect(v.views).toEqual(['front', 'back', 'left', 'right', 'head']);
    expect(v.errors.map((e) => e.message)).toEqual([BODY_MESSAGES.empty]);

    const markerId = await body.addMarker(dev.ctx, diagramId, { view: 'front', x: 0.73, y: 0.35 });
    const mark = (await markView(dev.db, diagramId, markerId, now))!;
    expect(mark.index).toBe(0);
    expect(mark.errors.get('types')).toBe(BODY_MESSAGES.types);
    const front = regionsOf(currentOutline('all', 'front'));
    expect(new Set(mark.areaChoices.slice(0, front.length).map((a) => a.key))).toEqual(new Set(front));
    expect(mark.areaChoices[0]!.key).toBe('head');
    expect(mark.areaChoices.findIndex((a) => a.key === 'chest')).toBeLessThan(mark.areaChoices.findIndex((a) => a.key === 'legs'));
    expect(mark.typeChoices.some((t) => t.key === 'bruise')).toBe(true);

    await body.updateMarker(dev.ctx, markerId, { types: ['bruise'] });
    v = (await diagramView(dev.db, diagramId, now))!;
    expect(v.errors).toEqual([]);
    await visits.submitVisit(dev.ctx, noteId);
    v = (await diagramView(dev.db, diagramId, now))!;
    expect(v).toMatchObject({ editable: false, canCorrect: true, canDiscard: false, status: { label: 'Waiting to send' } });
    await dev.engine.syncNow('submit');
    const v2 = await body.startCorrection(dev.ctx, diagramId);
    const correction = (await diagramView(dev.db, v2, now))!;
    expect(correction).toMatchObject({ editable: true, canSend: true, status: { label: 'Correction' } });
    expect(correction.versions.map((x) => [x.revision, x.state])).toEqual([
      [1, 'synced'],
      [2, 'draft'],
    ]);
    const first = (await diagramView(dev.db, diagramId, now))!;
    expect(first).toMatchObject({ laterVersionId: v2, canCorrect: false });

    await setMetaJson(dev.db, 'permissions', {});
    expect(await diagramView(dev.db, diagramId, now)).toBeNull();
    expect((await noteDiagramsView(dev.db, noteId, now)).note).toBeNull();
  });

  it('MOB-BODY-06 a photo taken for the mark joins it, one deleted before sending leaves it, and photos of the earlier version stay', async () => {
    const diagramId = await body.startDiagram(dev.ctx, noteId, k.mia);
    const markerId = await bruise(diagramId);
    const caseRef = { kind: 'cps' as const, id: k.c.id };
    const a = newId(dev.ctx);
    const b = newId(dev.ctx);
    await insertFile(dev.db, a, caseRef, { type: OWNER_MARKER, id: markerId }, 'photo', INJURY_DOCUMENT_CATEGORY, 'image/jpeg', new Uint8Array([1]), dev.clock.now());
    await insertFile(dev.db, b, caseRef, { type: OWNER_MARKER, id: markerId }, 'photo', INJURY_DOCUMENT_CATEGORY, 'image/jpeg', new Uint8Array([2]), dev.clock.now());
    expect((await markView(dev.db, diagramId, markerId, dev.clock.now()))!.unlinked).toEqual([a, b]);
    expect(await body.syncMarkerPhotos(dev.ctx, markerId)).toBe(true);
    expect((await repo.getMarker(dev.db, markerId))!.photoIds).toEqual([a, b]);
    expect(await body.syncMarkerPhotos(dev.ctx, markerId)).toBe(false);
    await expect(body.unlinkPhoto(dev.ctx, markerId, a)).rejects.toThrow('PHOTO_OWNED');

    // The worker deleted photo b in the photo screen before it was sent.
    await dev.db.run('DELETE FROM attachment WHERE id = ?', [b]);
    expect(await body.syncMarkerPhotos(dev.ctx, markerId)).toBe(true);
    expect((await repo.getMarker(dev.db, markerId))!.photoIds).toEqual([a]);

    await visits.submitVisit(dev.ctx, noteId);
    await dev.engine.syncNow('submit');
    const v2 = await body.startCorrection(dev.ctx, diagramId);
    const copied = (await repo.getDiagram(dev.db, v2))!.markers[0]!;
    expect(copied.photoIds).toEqual([a]);
    // A photo of the earlier version stays linked even when its file is no longer on the device.
    await dev.db.run('DELETE FROM attachment WHERE id = ?', [a]);
    expect(await body.syncMarkerPhotos(dev.ctx, copied.id)).toBe(false);
    await body.unlinkPhoto(dev.ctx, copied.id, a);
    expect((await repo.getMarker(dev.db, copied.id))!.photoIds).toEqual([]);
  });

  it('MOB-BODY-07 the device makes the PDF of each sent version once, and gives up on a failing render after a few tries', async () => {
    const diagramId = await body.startDiagram(dev.ctx, noteId, k.mia);
    await bruise(diagramId);
    const rendered: string[] = [];
    let fail = true;
    const worker = startPdfWorker(dev.ctx, async (html) => {
      rendered.push(html);
      if (fail) throw new Error('print failed');
      return new TextEncoder().encode('%PDF-1.7');
    });
    await worker.run();
    expect(rendered).toHaveLength(0);
    await visits.submitVisit(dev.ctx, noteId);
    for (let i = 0; i < MAX_ATTEMPTS + 2; i += 1) {
      dev.db.touch('body_diagram');
      await new Promise((r) => setTimeout(r, 0));
      await worker.run();
    }
    expect(rendered).toHaveLength(MAX_ATTEMPTS);
    expect((await repo.getDiagram(dev.db, diagramId))!.renderedAttachmentId).toBeNull();
    worker.stop();

    fail = false;
    const again = startPdfWorker(dev.ctx, async () => new TextEncoder().encode('%PDF-1.7'));
    await again.run();
    const pdf = (await repo.getDiagram(dev.db, diagramId))!.renderedAttachmentId;
    expect(pdf).not.toBeNull();
    expect(media.stored).toHaveLength(1);
    await again.run();
    expect(media.stored).toHaveLength(1);
    again.stop();
  });

  it('My Day lists a refused diagram and an unsent correction, naming only the case', async () => {
    const diagramId = await body.startDiagram(dev.ctx, noteId, k.mia);
    await bruise(diagramId);
    expect(await bodyDiagramTasks(dev.ctx)).toEqual([]);
    server.user('worker1').permissions[INJURY_CATEGORY_PERMISSION] = 'read';
    await visits.submitVisit(dev.ctx, noteId);
    await dev.engine.syncNow('submit');
    const tasks = await bodyDiagramTasks(dev.ctx);
    expect(tasks).toEqual([
      { key: `body-diagram:${diagramId}`, label: 'Body diagram needs attention', detail: `Case ${k.c.caseNumber}`, href: `/body-diagram/${diagramId}`, urgent: true },
    ]);
    expect(JSON.stringify(tasks)).not.toMatch(/Mia|Bruise|bruise/);
    await setMetaJson(dev.db, 'permissions', {});
    expect(await bodyDiagramTasks(dev.ctx)).toEqual([]);
  });
});
