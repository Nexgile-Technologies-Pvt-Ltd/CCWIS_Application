import { StandInServer } from '../../../test/stand-in-ccwis/src/server';
import { bodyDiagrams } from '../../../test/stand-in-ccwis/src/features/body-diagram';
import { createDevice, type TestDevice } from '../../../test/device';
import * as attachments from '@/core/db/repos/attachments';
import { textToRichNote, type ContactDraft } from '@/core/domain/contact-note-rules';
import { nodeCrypto } from '@/core/security/node-crypto';
import { Vault, type FileStore } from '@/core/security/vault';
import * as visits from '@/services/contacts';
import * as media from '@/features/media/api';
import { mediaFeature } from '@/features/media';
import { boundMedia } from '@/features/media/context';
import { INJURY_DOCUMENT_CATEGORY, OWNER_MARKER } from './model';
import * as repo from './repo';
import * as body from './service';

/**
 * The body diagram with the media feature's real file API (no stand-in): a photo taken for a mark in
 * the camera screen, the diagram, its photo and its PDF reach CCWIS in order (MOB-BODY-06, -07).
 */
function memoryFiles(): FileStore {
  const files = new Map<string, Uint8Array>();
  return {
    async write(p, b) {
      files.set(p, b);
    },
    async read(p) {
      const b = files.get(p);
      if (!b) throw new Error('missing');
      return b;
    },
    async remove(p) {
      files.delete(p);
    },
    async removeAll() {
      files.clear();
    },
    async exists(p) {
      return files.has(p);
    },
  };
}

function jpeg(seed: number): Uint8Array {
  const b = new Uint8Array(2048);
  for (let i = 0; i < b.length; i++) b[i] = (i * 13 + seed) & 255;
  b[0] = 0xff;
  b[1] = 0xd8;
  return b;
}

describe('body diagram with the media feature', () => {
  let server: StandInServer;
  let dev: TestDevice;
  let unbind: () => void;

  beforeEach(async () => {
    server = new StandInServer();
    dev = await createDevice(server, { engine: { files: mediaFeature.fileStep } });
    const dataKey = nodeCrypto.randomBytes(32);
    unbind = media.bindMedia({ ...dev.ctx, vault: new Vault(memoryFiles(), nodeCrypto, () => dataKey) });
    await dev.engine.syncNow('sign-in');
  });

  afterEach(() => {
    unbind();
    dev.engine.stop();
  });

  it('sends the diagram, then the mark photo and the PDF as complete documents of the note in the injury category', async () => {
    const c = server.state.cases.find((x) => x.kind === 'cps' && x.caseLabel === 'Calder family')!;
    const person = (given: string) => c.people.find((p) => p.person?.givenName === given)!.personId;
    const noteId = await visits.newVisit(dev.ctx, 'cps', c.id);
    const now = dev.clock.now();
    const draft: ContactDraft = {
      type: 'home-visit',
      purposes: ['cps'],
      occurredAt: new Date(now - 3_600_000).toISOString(),
      endedAt: new Date(now - 1_800_000).toISOString(),
      location: '',
      locationCode: 'family-home',
      direction: 'initiated',
      completed: true,
      participantPersonIds: [person('Dana')],
      subjectPersonIds: [person('Mia')],
      otherPersons: [],
      childSeenAlone: true,
      inResidence: null,
      travelMinutes: 15,
      notes: textToRichNote('Saw the child at home.'),
    };
    await visits.saveDraft(dev.ctx, noteId, draft);
    const diagramId = await body.startDiagram(dev.ctx, noteId, person('Mia'));
    const markerId = await body.addMarker(dev.ctx, diagramId, { view: 'front', x: 0.73, y: 0.35 });
    await body.updateMarker(dev.ctx, markerId, { types: ['bruise'], lengthCm: 3 });

    // The camera screen stores the photo for the mark; nothing is queued for it yet.
    const { attachmentId: photoId } = await media.storeFile(boundMedia()!, {
      caseRef: { kind: 'cps', id: c.id },
      owner: { type: OWNER_MARKER, id: markerId },
      kind: 'photo',
      category: INJURY_DOCUMENT_CATEGORY,
      title: 'Body diagram, mark 1, photo 1',
      fileName: 'IMG_0001.jpg',
      contentType: 'image/jpeg',
      bytes: jpeg(1),
    });
    await dev.engine.syncNow('manual');
    expect((await attachments.getAttachment(dev.db, photoId))!.state).toBe('captured');
    expect(await body.syncMarkerPhotos(dev.ctx, markerId)).toBe(true);

    await visits.submitVisit(dev.ctx, noteId);
    const pdfId = await body.renderPdf(dev.ctx, diagramId, async () => new TextEncoder().encode('%PDF-1.7 body diagram'));
    await dev.engine.syncNow('submit');
    await dev.engine.syncNow('submit');
    await dev.engine.syncNow('submit');

    expect((await repo.getDiagram(dev.db, diagramId))!.state).toBe('synced');
    expect(bodyDiagrams(server.state)[diagramId]!.markers[0]!.photoIds).toEqual([photoId]);
    for (const id of [photoId, pdfId]) {
      expect((await attachments.getAttachment(dev.db, id))!.state).toBe('complete');
      expect(server.state.documents[id]).toMatchObject({ subjectType: 'investigation.contact', subjectId: noteId, category: INJURY_DOCUMENT_CATEGORY, complete: true });
    }
    expect(server.state.records['document-index-fields']).toMatchObject({ [photoId]: { 'marker-id': markerId }, [pdfId]: { 'body-diagram-id': diagramId } });
  });
});
