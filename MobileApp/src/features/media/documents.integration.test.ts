import { createHash } from 'node:crypto';
import { StandInServer } from '../../../test/stand-in-ccwis/src/server';
import { createDevice, sw, type TestDevice } from '../../../test/device';
import { DEFAULT_SETTINGS, type MobileSettings } from '@/core/api/types';
import * as attachments from '@/core/db/repos/attachments';
import * as brief from '@/core/db/repos/briefcase';
import { nodeCrypto } from '@/core/security/node-crypto';
import { Vault, type FileStore } from '@/core/security/vault';
import { bindMedia, type MediaContext } from './context';
import {
  bindDocuments,
  caseHasUnsentFiles,
  DocumentError,
  keepDocument,
  keptCaseDocuments,
  listCaseDocuments,
  personPhoto,
  readKept,
  releaseDocument,
  storedBytes,
  syncPersonPhotos,
  type OnlineDeps,
} from './documents';
import { mediaFeature } from './index';
import * as media from './api';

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

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

interface Phone {
  server: StandInServer;
  dev: TestDevice;
  files: ReturnType<typeof memoryFiles>;
  ctx: MediaContext;
  deps: OnlineDeps;
  limits: { maxFilesBytes: number };
  unbind: () => void;
}

async function phone(server = new StandInServer(), username = 'worker1'): Promise<Phone> {
  const dev = await createDevice(server, { username, engine: { files: mediaFeature.fileStep, onPulled: (db) => mediaFeature.onPulled!(db) } });
  const files = memoryFiles();
  const dataKey = nodeCrypto.randomBytes(32);
  const ctx: MediaContext = { ...dev.ctx, vault: new Vault(files, nodeCrypto, () => dataKey) };
  const limits = { maxFilesBytes: DEFAULT_SETTINGS.maxFilesBytes };
  const deps: OnlineDeps = {
    api: dev.api,
    fetch: server.fetch as OnlineDeps['fetch'],
    settings: (): MobileSettings => ({ ...DEFAULT_SETTINGS, ...limits }),
    lowBandwidth: () => false,
  };
  const u1 = bindMedia(ctx);
  const u2 = bindDocuments(deps);
  await dev.engine.syncNow('sign-in');
  return { server, dev, files, ctx, deps, limits, unbind: () => (u1(), u2()) };
}

function cpsCase(server: StandInServer, family: string) {
  const c = server.state.cases.find((x) => x.kind === 'cps' && x.caseLabel.startsWith(family));
  if (!c) throw new Error(family);
  return c;
}

function serverBytes(server: StandInServer, id: string): Uint8Array {
  return new Uint8Array(Buffer.from((server.state.records['document-blobs'] as Record<string, string>)[id]!, 'base64'));
}

describe('case documents kept on the device (MOB-BRF-03)', () => {
  let p: Phone;
  afterEach(() => p?.unbind());

  it('lists the case documents in the categories the worker may read', async () => {
    p = await phone();
    const c = p.server.state.cases[0]!;
    const docs = await listCaseDocuments(p.deps, c.kind, c.id);
    expect(docs.map((d) => d.title)).toEqual(
      expect.arrayContaining(['Safety plan, signed', 'School attendance letter', 'Home exterior', 'Court order', 'Medical release (being checked)']),
    );
    expect(docs.find((d) => d.title.startsWith('Medical'))!.scanStatus).toBe('pending');
    // Newest first (documents.controller.ts:122).
    expect([...docs].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((d) => d.id)).toEqual(docs.map((d) => d.id));

    const q = await phone(p.server, 'worker2');
    const c2 = q.server.state.cases.find((x) => x.workerId === q.server.user('worker2').id)!;
    const theirs = await listCaseDocuments(q.deps, c2.kind, c2.id);
    expect(theirs.length).toBeGreaterThan(0);
    expect(theirs.some((d) => d.categoryKey === 'court')).toBe(false);
    q.unbind();
  });

  it('downloads a document straight into the vault, checks its hash, and releases it', async () => {
    p = await phone();
    const c = p.server.state.cases[0]!;
    const doc = (await listCaseDocuments(p.deps, c.kind, c.id)).find((d) => d.title === 'Safety plan, signed')!;
    const before = await storedBytes(p.dev.db);
    const kept = await keepDocument(p.ctx, p.deps, c.kind, c.id, doc);
    const original = serverBytes(p.server, doc.id);
    expect(kept).toMatchObject({ state: 'kept', sha256: sha(original), sizeBytes: original.byteLength, contentType: 'application/pdf' });
    // Sealed: the vault file is not the plain PDF.
    const sealed = p.files.files.get(kept.vaultPath!)!;
    expect(Buffer.from(sealed).includes(Buffer.from('%PDF'))).toBe(false);
    expect(Buffer.from(await readKept(p.ctx, doc.id)).equals(Buffer.from(original))).toBe(true);
    expect(await storedBytes(p.dev.db)).toBe(before + original.byteLength);
    expect((await keptCaseDocuments(p.dev.db, c.kind, c.id)).map((k) => k.documentId)).toEqual([doc.id]);

    await releaseDocument(p.ctx, doc.id);
    expect(p.files.files.has(kept.vaultPath!)).toBe(false);
    expect(await keptCaseDocuments(p.dev.db, c.kind, c.id)).toEqual([]);
    // The download was audited by CCWIS's route in the real server; the stand-in only serves the bytes.
  });

  it('says why a document cannot be kept: virus check, offline, no room, changed file', async () => {
    p = await phone();
    const c = p.server.state.cases[0]!;
    const docs = await listCaseDocuments(p.deps, c.kind, c.id);
    const pending = docs.find((d) => d.scanStatus === 'pending')!;
    await expect(keepDocument(p.ctx, p.deps, c.kind, c.id, pending)).rejects.toMatchObject({
      code: 'SCAN_PENDING',
      message: 'This document is still being checked for viruses. Try again shortly.',
    });

    const letter = docs.find((d) => d.title === 'School attendance letter')!;
    await sw(p.server, '/switches', { offline: true });
    await expect(keepDocument(p.ctx, p.deps, c.kind, c.id, letter)).rejects.toMatchObject({ code: 'OFFLINE' });
    await sw(p.server, '/switches', { offline: false });

    p.limits.maxFilesBytes = 100;
    await expect(keepDocument(p.ctx, p.deps, c.kind, c.id, letter)).rejects.toMatchObject({ code: 'NO_ROOM' });
    p.limits.maxFilesBytes = DEFAULT_SETTINGS.maxFilesBytes;

    // The bytes in the store differ from the hash CCWIS lists.
    const sealedBefore = p.files.files.size; // the person photos fetched at sign-in
    (p.server.state.records['document-blobs'] as Record<string, string>)[letter.id] = Buffer.from('changed').toString('base64');
    const err = await keepDocument(p.ctx, p.deps, c.kind, c.id, letter).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DocumentError);
    expect((err as DocumentError).code).toBe('HASH_MISMATCH');
    expect(p.files.files.size).toBe(sealedBefore);
    expect(await keptCaseDocuments(p.dev.db, c.kind, c.id)).toEqual([]);
  });

  it('removes kept documents and sent files when their case leaves the device (MOB-BRF-05)', async () => {
    p = await phone();
    const c = cpsCase(p.server, 'Brandt');
    const doc = (await listCaseDocuments(p.deps, 'cps', c.id)).find((d) => d.title === 'Court order')!;
    const kept = await keepDocument(p.ctx, p.deps, 'cps', c.id, doc);
    const { attachmentId } = await media.storeFile(p.ctx, {
      caseRef: { kind: 'cps', id: c.id },
      owner: media.caseOwner(c.id),
      kind: 'scan',
      category: 'case-records',
      title: 'Signed release',
      fileName: 'scan.pdf',
      contentType: 'application/pdf',
      bytes: new Uint8Array(Buffer.from('%PDF-1.4 synthetic')),
    });
    await p.dev.engine.syncNow('submit');
    await p.dev.engine.syncNow('submit');
    const sent = await attachments.getAttachment(p.dev.db, attachmentId);
    expect(sent!.state).toBe('complete');
    expect(await caseHasUnsentFiles(p.dev.db, 'cps', c.id)).toBe(false);

    await sw(p.server, `/cases/cps/${c.id}/reassign`, { to: 'worker2' });
    await p.dev.engine.syncNow('manual');
    expect(await brief.getCase(p.dev.db, 'cps', c.id)).toBeNull();
    expect(await keptCaseDocuments(p.dev.db, 'cps', c.id)).toEqual([]);
    expect(p.files.files.has(kept.vaultPath!)).toBe(false);
    expect(await attachments.getAttachment(p.dev.db, attachmentId)).toBeNull();
    expect(p.files.files.has(sent!.vaultPath)).toBe(false);
  });

  it('holds a case on the device while one of its files is still uploading', async () => {
    p = await phone();
    const c = cpsCase(p.server, 'Brandt');
    const { attachmentId } = await media.storeFile(p.ctx, {
      caseRef: { kind: 'cps', id: c.id },
      owner: media.caseOwner(c.id),
      kind: 'scan',
      category: 'case-records',
      title: 'Signed release',
      fileName: 'scan.pdf',
      contentType: 'application/pdf',
      bytes: new Uint8Array(Buffer.from('%PDF-1.4 synthetic')),
    });
    await attachments.updateAttachment(p.dev.db, attachmentId, { state: 'upload' }, new Date().toISOString());
    expect(await caseHasUnsentFiles(p.dev.db, 'cps', c.id)).toBe(true);
    expect(await caseHasUnsentFiles(p.dev.db, 'service', c.id)).toBe(false);
  });
});

describe('person photos (MOB-SUM-02)', () => {
  let p: Phone;
  afterEach(() => p?.unbind());

  it('keeps permitted photos after a sync and shows "on file" when the category is refused', async () => {
    p = await phone();
    // The sign-in sync ran onPulled, which fetched the photos.
    const withPhoto = p.server.state.cases[0]!.people[0]!;
    const docId = withPhoto.photoDocumentId!;
    expect(docId).toBeTruthy();
    expect(await personPhoto(p.dev.db, withPhoto.personId, docId)).toEqual({ state: 'kept', documentId: docId, contentType: 'image/png' });
    const bytes = await readKept(p.ctx, docId);
    expect(Buffer.from(bytes.subarray(1, 4)).toString('latin1')).toBe('PNG');
    expect(await personPhoto(p.dev.db, p.server.state.cases[0]!.people[1]!.personId, null)).toEqual({ state: 'none' });

    // Permission withdrawn in CCWIS: the photo is refused (403) and the screen says "on file".
    await releaseDocument(p.ctx, docId);
    p.server.user('worker1').permissions['documents.category-person-photo.access'] = 'none';
    await syncPersonPhotos(p.ctx, p.deps);
    expect(await personPhoto(p.dev.db, withPhoto.personId, docId)).toEqual({ state: 'on-file' });
    // Asked again only after a day.
    const again = await syncPersonPhotos(p.ctx, p.deps);
    expect(again.fetched).toBe(0);
  });

  it('gets no photo id at all for a worker without the person-photo category', async () => {
    p = await phone(new StandInServer(), 'worker2');
    const stored = await brief.listCases(p.dev.db);
    expect(stored.flatMap((c) => c.data.people).every((x) => !x.photoDocumentId)).toBe(true);
  });

  it('holds photo downloads in low-bandwidth mode', async () => {
    p = await phone();
    const withPhoto = p.server.state.cases[0]!.people[0]!;
    await releaseDocument(p.ctx, withPhoto.photoDocumentId!);
    const r = await syncPersonPhotos(p.ctx, { ...p.deps, lowBandwidth: () => true });
    expect(r.fetched).toBe(0);
    expect(await personPhoto(p.dev.db, withPhoto.personId, withPhoto.photoDocumentId)).toEqual({ state: 'on-file' });
  });
});
