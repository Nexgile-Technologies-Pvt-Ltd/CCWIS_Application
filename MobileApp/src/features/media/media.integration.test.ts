import { createHash } from 'node:crypto';
import { StandInServer } from '../../../test/stand-in-ccwis/src/server';
import type { StandInAnnotation } from '../../../test/stand-in-ccwis/src/features/media';
import { createDevice, sw, type TestDevice } from '../../../test/device';
import * as attachments from '@/core/db/repos/attachments';
import * as outbox from '@/core/db/repos/outbox';
import { textToRichNote, type ContactDraft } from '@/core/domain/contact-note-rules';
import { nodeCrypto } from '@/core/security/node-crypto';
import { Vault, type FileStore } from '@/core/security/vault';
import { createRegistry } from '@/core/sync/handlers';
import * as visits from '@/services/contacts';
import { mediaFeature } from './index';
import * as media from './api';
import { registerMediaHandlers } from './handlers';
import * as repo from './repo';
import { runFileStep } from './upload';
import type { Shape } from './annotations';

const MIN = 60_000;

function memoryFiles(): FileStore & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();
  return {
    files,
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

/** Synthetic photo bytes (not a real image; the server only hashes and sizes them). */
function photoBytes(seed: number, size = 4096): Uint8Array {
  const b = new Uint8Array(size);
  for (let i = 0; i < size; i++) b[i] = (i * 31 + seed * 7) & 255;
  b[0] = 0xff;
  b[1] = 0xd8;
  return b;
}

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

interface Phone {
  server: StandInServer;
  dev: TestDevice;
  files: ReturnType<typeof memoryFiles>;
  ctx: media.MediaContext;
  unbind: () => void;
}

async function phone(server = new StandInServer()): Promise<Phone> {
  const dev = await createDevice(server, { engine: { files: mediaFeature.fileStep } });
  const files = memoryFiles();
  const dataKey = nodeCrypto.randomBytes(32);
  const ctx: media.MediaContext = { ...dev.ctx, vault: new Vault(files, nodeCrypto, () => dataKey) };
  const unbind = media.bindMedia(ctx);
  await dev.engine.syncNow('sign-in');
  return { server, dev, files, ctx, unbind };
}

function cpsCase(server: StandInServer, family: string) {
  const c = server.state.cases.find((x) => x.kind === 'cps' && x.caseLabel.startsWith(family));
  if (!c) throw new Error(family);
  return c;
}

function homeVisit(dev: TestDevice, people: string[]): ContactDraft {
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
    participantPersonIds: [people[0]!],
    subjectPersonIds: [people[1] ?? people[0]!],
    otherPersons: [],
    childSeenAlone: true,
    inResidence: null,
    travelMinutes: 20,
    notes: textToRichNote('Saw the child at home.'),
  };
}

async function draftNote(p: Phone, family = 'Calder') {
  const c = cpsCase(p.server, family);
  const id = await visits.newVisit(p.dev.ctx, 'cps', c.id);
  await visits.saveDraft(p.dev.ctx, id, homeVisit(p.dev, c.people.map((x) => x.personId)));
  return { c, id };
}

function photo(caseId: string, owner: media.OwnerRef, bytes: Uint8Array, title = 'Front porch'): media.StoreFileInput {
  return {
    caseRef: { kind: 'cps', id: caseId },
    owner,
    kind: 'photo',
    category: 'case-records',
    title,
    fileName: 'IMG_0001.jpg',
    contentType: 'image/jpeg',
    bytes,
    preview: photoBytes(99, 256),
    facts: { width: 4000, height: 3000 },
  };
}

const get = async (p: Phone, id: string) => (await attachments.getAttachment(p.dev.db, id))!;
const fileCmds = async (p: Phone, id: string) => (await outbox.listForRecord(p.dev.db, id)).map((i) => `${i.type}:${i.state}`);

describe('photos, files and uploads against the stand-in CCWIS', () => {
  let p: Phone;

  beforeEach(async () => {
    p = await phone();
  });

  afterEach(() => {
    p.unbind();
    p.dev.engine.stop();
  });

  it('MOB-ATT-01, MOB-ATT-02, MOB-ATT-04: a photo on a visit note is sealed in the vault, waits for the note, uploads and matches CCWIS’s hash', async () => {
    const { c, id: noteId } = await draftNote(p);
    const bytes = photoBytes(1);
    const { attachmentId } = await media.storeFile(p.ctx, photo(c.id, media.contactOwner(noteId), bytes));

    // In the vault, sealed: the stored bytes are not the photo, and its hash and size were taken at capture.
    let a = await get(p, attachmentId);
    expect(a).toMatchObject({ state: 'captured', sha256: sha(bytes), sizeBytes: bytes.length, ownerType: 'contact', ownerId: noteId });
    const sealed = p.files.files.get(a.vaultPath)!;
    expect(Buffer.from(sealed).includes(Buffer.from(bytes.slice(0, 64)))).toBe(false);
    expect(await media.readFile(p.ctx, attachmentId)).toEqual(bytes);
    expect(await media.readPreview(p.ctx, attachmentId)).toEqual(photoBytes(99, 256));
    // The note is a draft, so nothing is queued yet (Spec, tech §6.6 step 2).
    expect(await fileCmds(p, attachmentId)).toEqual([]);
    expect(await media.unsentFileCount(p.dev.db)).toBe(1);

    expect((await visits.submitVisit(p.dev.ctx, noteId)).ok).toBe(true);
    await p.dev.engine.syncNow('submit');

    a = await get(p, attachmentId);
    expect(a.state).toBe('complete');
    expect(a.documentId).toBe(attachmentId);
    expect(await fileCmds(p, attachmentId)).toEqual(['file.attach:applied', 'file.complete:applied']);
    const doc = p.server.state.documents[attachmentId]!;
    expect(doc).toMatchObject({ complete: true, subjectType: 'investigation.contact', subjectId: noteId, category: 'case-records', contentType: 'image/jpeg', sha256: sha(bytes) });
    expect((await repo.getMediaFile(p.dev.db, attachmentId))!.serverSha256).toBe(sha(bytes));
    expect(await media.unsentFileCount(p.dev.db)).toBe(0);
    // The device's audit fields travel with each command (MOB-SEC-08).
    expect(p.server.state.audit.some((e) => e.action === 'mobile.file.attach' && e.deviceId === p.dev.deviceId)).toBe(true);
  });

  it('MOB-ATT-02: a file on the case itself is queued at once, offline, and sent when CCWIS answers', async () => {
    const c = cpsCase(p.server, 'Brandt');
    await sw(p.server, '/switches', { offline: true });
    const bytes = new TextEncoder().encode('%PDF-1.4 synthetic shelter authorization');
    const { attachmentId } = await media.storeFile(p.ctx, {
      caseRef: { kind: 'cps', id: c.id },
      owner: media.caseOwner(c.id),
      kind: 'scan',
      category: 'signed-agreements',
      title: 'Shelter authorization',
      fileName: 'scan.pdf',
      contentType: 'application/pdf',
      bytes,
      facts: { pageCount: 1 },
    });
    expect(await fileCmds(p, attachmentId)).toEqual(['file.attach:queued']);
    await p.dev.engine.syncNow('submit');
    expect(p.dev.engine.getStatus().counts.unsent).toBe(1);

    await sw(p.server, '/switches', { offline: false });
    await p.dev.engine.syncNow('network');
    expect((await get(p, attachmentId)).state).toBe('complete');
    expect(p.server.state.documents[attachmentId]).toMatchObject({ subjectType: 'investigation.case', subjectId: c.id, fileName: 'scan.pdf', complete: true });
  });

  it('MOB-ATT-08: low-bandwidth mode sends text first and holds photos until the worker sends them', async () => {
    const c = cpsCase(p.server, 'Brandt');
    await p.dev.engine.setLowBandwidth(true);
    const shot = await media.storeFile(p.ctx, photo(c.id, media.caseOwner(c.id), photoBytes(2)));
    const scan = await media.storeFile(p.ctx, { ...photo(c.id, media.caseOwner(c.id), new TextEncoder().encode('%PDF-1.4 x')), kind: 'scan', contentType: 'application/pdf', fileName: 'a.pdf', preview: null });
    const { id: noteId } = await draftNote(p, 'Brandt');
    await visits.submitVisit(p.dev.ctx, noteId);
    await p.dev.engine.syncNow('submit');

    expect((await get(p, scan.attachmentId)).state).toBe('complete');
    expect((await get(p, shot.attachmentId)).state).toBe('attaching');
    expect(p.dev.engine.getStatus().counts.held).toBe(1);
    const view = (await media.getAttachmentView(p.dev.db, shot.attachmentId, true))!;
    expect(view.status).toEqual({ key: 'held', label: 'Held for a better connection' });

    await media.sendNow(p.ctx, [shot.attachmentId]);
    await p.dev.engine.syncNow('manual');
    expect((await get(p, shot.attachmentId)).state).toBe('complete');
  });

  it('MOB-ATT-08: an upload already under way waits in low-bandwidth mode too', async () => {
    const c = cpsCase(p.server, 'Brandt');
    const realUpload = p.dev.api.upload.bind(p.dev.api);
    p.dev.api.upload = async () => ({ ok: false, status: null });
    const { attachmentId } = await media.storeFile(p.ctx, photo(c.id, media.caseOwner(c.id), photoBytes(3)));
    await p.dev.engine.syncNow('submit');
    expect((await get(p, attachmentId)).state).toBe('upload');
    p.dev.api.upload = realUpload;

    await repo.updateMediaFile(p.dev.db, attachmentId, { nextUploadAt: null });
    const settings = p.dev.engine.settings();
    expect(await runFileStep(p.ctx, p.dev.api, { lowBandwidth: true, settings })).toBe(false);
    expect((await get(p, attachmentId)).state).toBe('upload');
    await media.sendNow(p.ctx, 'all');
    expect(await runFileStep(p.ctx, p.dev.api, { lowBandwidth: true, settings })).toBe(true);
    expect((await get(p, attachmentId)).state).toBe('completing');
  });

  it('MOB-ATT-06: a broken upload retries with backoff, and an expired URL is replaced by a fresh one', async () => {
    const c = cpsCase(p.server, 'Brandt');
    const realUpload = p.dev.api.upload.bind(p.dev.api);
    let puts = 0;
    p.dev.api.upload = async (...args) => {
      puts += 1;
      return puts === 1 ? { ok: false, status: null } : realUpload(...args);
    };
    const { attachmentId } = await media.storeFile(p.ctx, photo(c.id, media.caseOwner(c.id), photoBytes(4)));
    await p.dev.engine.syncNow('submit');
    let a = await get(p, attachmentId);
    let mf = (await repo.getMediaFile(p.dev.db, attachmentId))!;
    expect(a.state).toBe('upload');
    expect(mf.uploadAttempts).toBe(1);
    expect(Date.parse(mf.nextUploadAt!)).toBeGreaterThan(p.dev.clock.now());
    expect(mf.lastError?.code).toBe('UPLOAD_INTERRUPTED');
    const firstUrl = a.uploadUrl;

    // Not due yet: the next pass waits.
    const settings = p.dev.engine.settings();
    expect(await runFileStep(p.ctx, p.dev.api, { lowBandwidth: false, settings })).toBe(false);
    expect(puts).toBe(1);

    // Later, and CCWIS's URL has expired: the PUT is refused, a fresh URL is fetched and used at once.
    await repo.updateMediaFile(p.dev.db, attachmentId, { nextUploadAt: null });
    p.server.state.documents[attachmentId]!.uploadExpiresAt = new Date(Date.now() - 1000).toISOString();
    await p.dev.engine.syncNow('retry');
    a = await get(p, attachmentId);
    expect(a.state).toBe('complete');
    expect(puts).toBe(3);
    expect(firstUrl).not.toBeNull();
    mf = (await repo.getMediaFile(p.dev.db, attachmentId))!;
    expect(mf.uploadAttempts).toBe(0);
    expect(mf.lastError).toBeNull();
  });

  it('MOB-ATT-06, C7: a large video goes in parts, and a broken upload resumes from the last confirmed part', async () => {
    const c = cpsCase(p.server, 'Brandt');
    const MiB = 1024 * 1024;
    const bytes = photoBytes(7, 12 * MiB); // three parts: 5, 5 and 2 MiB
    const realUpload = p.dev.api.upload.bind(p.dev.api);
    const sent: string[] = [];
    let breakPart3 = true;
    p.dev.api.upload = async (url, body, type, timeoutMs) => {
      const part = /\/part\/(\d+)/.exec(url)?.[1] ?? 'whole';
      sent.push(part);
      if (part === '3' && breakPart3) {
        breakPart3 = false;
        return { ok: false, status: null };
      }
      return realUpload(url, body, type, timeoutMs);
    };
    const { attachmentId } = await media.storeFile(p.ctx, {
      caseRef: { kind: 'cps', id: c.id },
      owner: media.caseOwner(c.id),
      kind: 'video',
      category: 'case-records',
      title: 'Porch video',
      fileName: 'porch.mp4',
      contentType: 'video/mp4',
      bytes,
      facts: { durationMs: 30_000 },
    });
    await p.dev.engine.syncNow('submit');
    expect(sent).toEqual(['1', '2', '3']);
    expect((await get(p, attachmentId)).state).toBe('upload');
    expect((await repo.getMediaFile(p.dev.db, attachmentId))!.lastError?.code).toBe('UPLOAD_INTERRUPTED');

    // Later: CCWIS holds parts 1 and 2, so only part 3 is sent again; file.complete joins them.
    await repo.updateMediaFile(p.dev.db, attachmentId, { nextUploadAt: null });
    await p.dev.engine.syncNow('retry');
    expect(sent).toEqual(['1', '2', '3', '3']);
    expect((await get(p, attachmentId)).state).toBe('complete');
    expect(p.server.state.documents[attachmentId]).toMatchObject({ complete: true, sha256: sha(bytes), sizeBytes: bytes.byteLength });
  });

  it('C7: the largest file follows the agency’s setting, which the device gets at bootstrap', async () => {
    const c = cpsCase(p.server, 'Brandt');
    p.server.state.settings = { ...p.server.state.settings, uploadMaxBytes: 1024 * 1024 };
    await p.dev.engine.syncNow('sign-in');
    const tooBig = media.storeFile(p.ctx, photo(c.id, media.caseOwner(c.id), photoBytes(5, 2 * 1024 * 1024)));
    await expect(tooBig).rejects.toMatchObject({ problems: [{ field: 'sizeBytes', code: 'TOO_LARGE', message: 'Files can be up to 1 MB.' }] });
  });

  it('MOB-ATT-06: an upload the app lost track of is confirmed by file.complete ("already complete")', async () => {
    const c = cpsCase(p.server, 'Brandt');
    const realUpload = p.dev.api.upload.bind(p.dev.api);
    // The PUT reaches CCWIS but the answer is lost.
    p.dev.api.upload = async (...args) => {
      await realUpload(...args);
      return { ok: false, status: null };
    };
    const { attachmentId } = await media.storeFile(p.ctx, photo(c.id, media.caseOwner(c.id), photoBytes(5)));
    await p.dev.engine.syncNow('submit');
    expect((await get(p, attachmentId)).state).toBe('upload');
    p.dev.api.upload = realUpload;
    // CCWIS completed it meanwhile (for example from an earlier device session).
    p.server.state.documents[attachmentId]!.complete = true;
    await repo.updateMediaFile(p.dev.db, attachmentId, { nextUploadAt: null });
    await p.dev.engine.syncNow('retry');
    expect((await get(p, attachmentId)).state).toBe('complete');
  });

  it('a lost answer to file.complete is settled by CCWIS’s duplicate answer', async () => {
    const c = cpsCase(p.server, 'Brandt');
    const realUpload = p.dev.api.upload.bind(p.dev.api);
    p.dev.api.upload = async () => ({ ok: false, status: null });
    const { attachmentId } = await media.storeFile(p.ctx, photo(c.id, media.caseOwner(c.id), photoBytes(6)));
    await p.dev.engine.syncNow('submit');
    p.dev.api.upload = realUpload;
    await repo.updateMediaFile(p.dev.db, attachmentId, { nextUploadAt: null });
    expect(await runFileStep(p.ctx, p.dev.api, { lowBandwidth: false, settings: p.dev.engine.settings() })).toBe(true);
    expect((await get(p, attachmentId)).state).toBe('completing');

    await sw(p.server, '/switches', { loseResponses: 1 });
    await p.dev.engine.syncNow('submit');
    expect((await get(p, attachmentId)).state).toBe('completing');
    expect(p.server.state.documents[attachmentId]!.complete).toBe(true);
    await p.dev.engine.syncNow('retry');
    expect((await get(p, attachmentId)).state).toBe('complete');
    const items = (await outbox.listForRecord(p.dev.db, attachmentId)).filter((i) => i.type === 'file.complete');
    expect(items.at(-1)!.result).toMatchObject({ result: 'duplicate' });
  });

  it('MOB-ATT-04: a hash mismatch goes to Needs attention, the file stays on the device, and the worker sends it again', async () => {
    const c = cpsCase(p.server, 'Brandt');
    const bytes = photoBytes(7);
    const realUpload = p.dev.api.upload.bind(p.dev.api);
    p.dev.api.upload = async (url, b, type, t) => {
      const corrupt = b.slice();
      corrupt[100] = corrupt[100]! ^ 0xff;
      return realUpload(url, corrupt, type, t);
    };
    const { attachmentId } = await media.storeFile(p.ctx, photo(c.id, media.caseOwner(c.id), bytes));
    await p.dev.engine.syncNow('submit');
    let view = (await media.getAttachmentView(p.dev.db, attachmentId))!;
    expect(view.attachment.state).toBe('attention');
    expect(view.status.key).toBe('attention');
    expect(view.file!.lastError).toMatchObject({ code: 'VALIDATION_FAILED', details: [{ code: 'HASH_MISMATCH' }] });
    expect(await media.readFile(p.ctx, attachmentId)).toEqual(bytes);
    expect(p.dev.engine.getStatus().counts.attention).toBe(1);

    p.dev.api.upload = realUpload;
    await media.retryAttachment(p.ctx, attachmentId);
    await p.dev.engine.syncNow('submit');
    view = (await media.getAttachmentView(p.dev.db, attachmentId))!;
    expect(view.attachment.state).toBe('complete');
    expect(await fileCmds(p, attachmentId)).toEqual(['file.attach:applied', 'file.complete:superseded', 'file.complete:applied']);
    expect(p.dev.engine.getStatus().counts.attention).toBe(0);
  });

  it('MOB-ATT-04: the device refuses CCWIS’s answer when the hash it reports differs from the capture hash', async () => {
    const c = cpsCase(p.server, 'Brandt');
    const { attachmentId } = await media.storeFile(p.ctx, photo(c.id, media.caseOwner(c.id), photoBytes(8)));
    const registry = createRegistry();
    registerMediaHandlers(registry);
    const item = (await outbox.listForRecord(p.dev.db, attachmentId))[0]!;
    await p.dev.db.transaction((tx) =>
      registry.get('file.complete')!.onApplied!(tx, { ...item, type: 'file.complete', seq: item.seq + 1000 }, { commandId: 'x', result: 'applied', record: { id: attachmentId, version: 1, sha256: 'ab'.repeat(32) } }, new Date().toISOString()),
    );
    const view = (await media.getAttachmentView(p.dev.db, attachmentId))!;
    expect(view.attachment.state).toBe('attention');
    expect(view.file!.lastError?.code).toBe('HASH_MISMATCH');
  });

  it('MOB-ATT-02: a refused attach goes to Needs attention; the worker fixes and resends it, or discards it', async () => {
    const c = cpsCase(p.server, 'Brandt');
    // A person who is not on this case: CCWIS cannot find the record.
    const stranger = '019a3025-0000-7000-8000-00000000dead';
    const refused = await media.storeFile(p.ctx, photo(c.id, { type: 'person', id: stranger }, photoBytes(9)));
    await p.dev.engine.syncNow('submit');
    let a = await get(p, refused.attachmentId);
    expect(a.state).toBe('attention');
    expect((await repo.getMediaFile(p.dev.db, a.id))!.lastError).toMatchObject({ code: 'NOT_FOUND', message: 'Record not found' });

    expect(await media.updateDetails(p.ctx, a.id, { title: '' })).toEqual([{ field: 'title', code: 'REQUIRED', message: 'Enter a title.' }]);
    expect(await media.updateDetails(p.ctx, a.id, { title: 'Porch, wider view' })).toEqual([]);
    await media.discardAttachment(p.ctx, a.id);
    expect(await attachments.getAttachment(p.dev.db, a.id)).toBeNull();
    expect(p.files.files.has(a.vaultPath)).toBe(false);
    expect(p.files.files.has(a.previewPath!)).toBe(false);
    expect(await fileCmds(p, a.id)).toEqual(['file.attach:superseded']);

    // A file refused for its details is fixed and sent as a new command.
    const second = await media.storeFile(p.ctx, photo(c.id, media.caseOwner(c.id), photoBytes(10)));
    await p.dev.db.run(`UPDATE outbox SET payload = json_set(payload, '$.title', '') WHERE record_id = ?`, [second.attachmentId]);
    await p.dev.engine.syncNow('submit');
    a = await get(p, second.attachmentId);
    expect(a.state).toBe('attention');
    await media.retryAttachment(p.ctx, a.id);
    await p.dev.engine.syncNow('submit');
    expect((await get(p, a.id)).state).toBe('complete');
    expect(await fileCmds(p, a.id)).toEqual(['file.attach:superseded', 'file.attach:applied', 'file.complete:applied']);
    // Once CCWIS holds the document the file cannot be discarded.
    await expect(media.discardAttachment(p.ctx, a.id)).rejects.toThrow('ATTACHMENT_IN_CCWIS');
  });

  it('MOB-ATT-07: an annotation waits for its photo, syncs beside it, and the original never changes', async () => {
    const { c, id: noteId } = await draftNote(p);
    const bytes = photoBytes(11);
    const { attachmentId } = await media.storeFile(p.ctx, photo(c.id, media.contactOwner(noteId), bytes));
    const arrow: Shape = { kind: 'arrow', from: [0.2, 0.2], to: [0.4, 0.45], colour: '#d83933', width: 0.01 };
    const saved = await media.saveAnnotation(p.ctx, attachmentId, { shapes: [arrow], label: 'Mark on left arm', comment: 'Child said it was from a fall.' });
    expect(saved).toMatchObject({ ok: true, queued: false });
    expect((await repo.getMediaFile(p.dev.db, attachmentId))!.annotationState).toBe('pending');
    expect(await media.readFile(p.ctx, attachmentId)).toEqual(bytes);

    await visits.submitVisit(p.dev.ctx, noteId);
    await p.dev.engine.syncNow('submit');
    expect((await get(p, attachmentId)).state).toBe('complete');
    expect((await repo.getMediaFile(p.dev.db, attachmentId))!.annotationState).toBe('synced');
    const annotationId = saved.ok ? saved.annotationId : '';
    const onServer = (p.server.state.records['annotations'] as Record<string, StandInAnnotation>)[annotationId]!;
    expect(onServer).toMatchObject({ documentId: attachmentId, label: 'Mark on left arm', version: 0, shapes: [arrow] });
    // The original in CCWIS is the file captured, unchanged.
    expect(p.server.state.documents[attachmentId]!.sha256).toBe(sha(bytes));

    // An edit is sent as a new file.annotate on the same annotation.
    const edit = await media.saveAnnotation(p.ctx, attachmentId, { shapes: [arrow], label: 'Mark on left forearm', comment: null });
    expect(edit).toMatchObject({ ok: true, queued: true, annotationId });
    await p.dev.engine.syncNow('submit');
    expect((await media.getAnnotation(p.dev.db, attachmentId))!.version).toBe(1);
    expect((p.server.state.records['annotations'] as Record<string, StandInAnnotation>)[annotationId]).toMatchObject({ version: 1, label: 'Mark on left forearm', comment: null });
    expect(await media.readFile(p.ctx, attachmentId)).toEqual(bytes);
  });

  it('body diagram files wait for their feature, which queues them with queueAttach (MOB-BODY-06 interface)', async () => {
    const { c, id: noteId } = await draftNote(p);
    await visits.submitVisit(p.dev.ctx, noteId);
    await p.dev.engine.syncNow('submit');
    const noteCommand = (await outbox.listForRecord(p.dev.db, noteId))[0]!.commandId;

    const markerId = '019a3025-0000-7000-8000-0000000000b1';
    const { attachmentId } = await media.storeFile(p.ctx, { ...photo(c.id, { type: 'body-marker', id: markerId }, photoBytes(12)), category: 'case-records' });
    await p.dev.engine.syncNow('manual');
    expect((await get(p, attachmentId)).state).toBe('captured');

    const now = new Date().toISOString();
    const first = await p.dev.db.transaction((tx) =>
      media.queueAttach(tx, p.ctx, { attachmentId, caseRef: { kind: 'cps', id: c.id }, subjectType: 'investigation.contact', subjectId: noteId, category: 'case-records', title: 'Marker 1', dependsOn: [noteCommand], now }),
    );
    const second = await p.dev.db.transaction((tx) =>
      media.queueAttach(tx, p.ctx, { attachmentId, caseRef: { kind: 'cps', id: c.id }, subjectType: 'investigation.contact', subjectId: noteId, category: 'case-records', title: 'Marker 1 photo', dependsOn: [noteCommand], now }),
    );
    expect(first).not.toBe(second);
    expect(await fileCmds(p, attachmentId)).toEqual(['file.attach:superseded', 'file.attach:queued']);
    await p.dev.engine.syncNow('submit');
    expect((await get(p, attachmentId)).state).toBe('complete');
    expect(p.server.state.documents[attachmentId]).toMatchObject({ title: 'Marker 1 photo', subjectId: noteId, complete: true });
    await expect(
      p.dev.db.transaction((tx) =>
        media.queueAttach(tx, p.ctx, { attachmentId, caseRef: { kind: 'cps', id: c.id }, subjectType: 'investigation.contact', subjectId: noteId, category: 'case-records', title: 'x', now }),
      ),
    ).rejects.toThrow('ATTACHMENT_ALREADY_ATTACHED');
  });

  it('with no session bound the handlers skip, and the file step’s sweep queues the files after binding', async () => {
    const { c, id: noteId } = await draftNote(p);
    const { attachmentId } = await media.storeFile(p.ctx, photo(c.id, media.contactOwner(noteId), photoBytes(13)));
    p.unbind();
    await visits.submitVisit(p.dev.ctx, noteId);
    await p.dev.engine.syncNow('submit');
    expect((await get(p, attachmentId)).state).toBe('captured');

    const requestSync = jest.fn();
    p.unbind = media.bindMedia({ ...p.ctx, requestSync });
    await p.dev.engine.syncNow('manual');
    // The sweep queued file.attach and CCWIS applied it; the upload needs the next pass, which it asked for.
    expect((await get(p, attachmentId)).state).toBe('upload');
    expect(requestSync).toHaveBeenCalledWith('submit');
    await p.dev.engine.syncNow('submit');
    expect((await get(p, attachmentId)).state).toBe('complete');
  });

  it('refuses a file with details CCWIS would refuse, before anything is stored', async () => {
    const c = cpsCase(p.server, 'Brandt');
    await expect(media.storeFile(p.ctx, { ...photo(c.id, media.caseOwner(c.id), photoBytes(14)), title: ' ' })).rejects.toMatchObject({
      problems: [{ field: 'title', code: 'REQUIRED' }],
    });
    expect(p.files.files.size).toBe(0);
    expect(await media.documentCategories(p.dev.db)).toContainEqual({ key: 'case-records', label: 'Case records' });
    expect((await media.documentCategories(p.dev.db)).some((x) => x.key === 'person-photo')).toBe(false);
  });
});
