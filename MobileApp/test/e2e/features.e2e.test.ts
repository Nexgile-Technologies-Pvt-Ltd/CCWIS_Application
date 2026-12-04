import { createHash } from 'node:crypto';
import * as attachments from '../../src/core/db/repos/attachments';
import * as outbox from '../../src/core/db/repos/outbox';
import * as visits from '../../src/services/contacts';
import * as media from '../../src/features/media/api';
import { boundMedia } from '../../src/features/media/context';
import { boundDocuments, keepDocument, listCaseDocuments, readKept } from '../../src/features/media/documents';
import * as approvals from '../../src/features/forms/approvals/service';
import * as forms from '../../src/features/forms/assessments/service';
import * as signatures from '../../src/features/forms/signatures/service';
import { checkIn, checkOut, openDirections, safetyDevice, startEmergency } from '../../src/features/safety';
import { listAlerts, unreadCount } from '../../src/features/notifications';
import { sendHeldNow } from '../../src/services/sync-center';
import { caseOnDevice, MIN, summary, visitDraft } from './flows';
import { livePhone, settle, type LivePhone } from './live-phone';
import { startLiveServer, type LiveServer } from './live-server';

/**
 * Photos and files, kept documents, assessments and approvals, e-signatures, visit safety and alerts
 * end to end over real HTTP: the app's feature services and its sync engine on one side, the stand-in CCWIS
 * server process on the other, with uploads to and downloads from its presigned URLs.
 */
jest.setTimeout(120_000);

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

/** Synthetic JPEG-like bytes (the server only sizes and hashes them). */
function photoBytes(seed: number, size = 48_000): Uint8Array {
  const b = new Uint8Array(size);
  for (let i = 0; i < size; i++) b[i] = (i * 31 + seed * 7) & 255;
  b[0] = 0xff;
  b[1] = 0xd8;
  return b;
}

let server: LiveServer;

beforeAll(async () => {
  server = await startLiveServer();
});
afterAll(async () => {
  await server.dispose();
});
afterEach(async () => {
  await server.admin('/switches', { offline: false, latencyMs: 0, clockOffsetMs: 0, serverErrors: false, loseResponses: 0 });
});

async function worker(): Promise<LivePhone> {
  const p = livePhone(server);
  await p.firstUse();
  return p;
}

/** Downloads a document the way the app's online Documents screen does: GET /documents/:id/download, then the signed URL. */
async function downloadAs(p: LivePhone, documentId: string): Promise<Uint8Array> {
  const link = await p.open().api.request<{ url: string }>('GET', `/documents/${documentId}/download`);
  const res = await fetch(link.url);
  expect(res.status).toBe(200);
  return new Uint8Array(await res.arrayBuffer());
}

describe('photos and files (MOB-ATT-01..08)', () => {
  it('a photo on a visit note is sealed in the vault, waits for the note, uploads over HTTP and CCWIS holds the same bytes', async () => {
    const p = await worker();
    const s = p.open();
    const ctx = boundMedia()!;
    expect(ctx.deviceId).toBe(s.ctx.deviceId);
    const c = await caseOnDevice(s, 'cps', 'Calder');
    const noteId = await visits.newVisit(s.ctx, 'cps', c.id);
    await visits.saveDraft(s.ctx, noteId, visitDraft(s, 'cps', c.data.people.map((x) => x.personId)));
    const bytes = photoBytes(1);
    const { attachmentId } = await media.storeFile(ctx, {
      caseRef: { kind: 'cps', id: c.id },
      owner: media.contactOwner(noteId),
      kind: 'photo',
      category: 'case-records',
      title: 'Front porch',
      fileName: 'IMG_0001.jpg',
      contentType: 'image/jpeg',
      bytes,
      preview: photoBytes(9, 512),
      facts: { width: 4000, height: 3000 },
    });
    // Nothing is sent before the note: the file waits for it.
    await s.engine.syncNow('manual');
    expect((await summary(server)).documents.find((d) => d.id === attachmentId)).toBeUndefined();

    expect((await visits.submitVisit(s.ctx, noteId)).ok).toBe(true);
    await s.engine.syncNow('submit');
    const att = (await attachments.getAttachment(s.db, attachmentId))!;
    expect(att.state).toBe('complete');
    expect((await summary(server)).documents.find((d) => d.id === attachmentId)).toMatchObject({ complete: true });
    // The bytes that left the vault are the bytes CCWIS keeps.
    const back = await downloadAs(p, attachmentId);
    expect(sha(back)).toBe(sha(bytes));
    expect(back.byteLength).toBe(bytes.byteLength);
    expect((await outbox.counts(s.db)).unsent).toBe(0);
    expect(await p.session.unsentCount()).toBe(0);
    s.engine.stop();
  });

  it('low-bandwidth mode sends the note first and holds the photo until the worker sends it (MOB-ATT-08)', async () => {
    const p = await worker();
    const s = p.open();
    const ctx = boundMedia()!;
    const c = await caseOnDevice(s, 'service', 'Okafor');
    await s.engine.setLowBandwidth(true);
    const { attachmentId } = await media.storeFile(ctx, {
      caseRef: { kind: 'service', id: c.id },
      owner: media.caseOwner(c.id),
      kind: 'photo',
      category: 'case-records',
      title: 'Bedroom',
      fileName: 'IMG_0002.jpg',
      contentType: 'image/jpeg',
      bytes: photoBytes(2),
      preview: photoBytes(8, 256),
      facts: { width: 1200, height: 900 },
    });
    await s.engine.syncNow('manual');
    expect(s.engine.getStatus().counts.held).toBeGreaterThan(0);
    expect((await summary(server)).documents.find((d) => d.id === attachmentId)).toBeUndefined();
    // The Sync tab's "Send held files now" (sync.tsx).
    await sendHeldNow(s.ctx, 'all-media');
    await s.engine.syncNow('manual');
    expect((await attachments.getAttachment(s.db, attachmentId))!.state).toBe('complete');
    expect((await summary(server)).documents.find((d) => d.id === attachmentId)).toMatchObject({ complete: true });
    await s.engine.setLowBandwidth(false);
    s.engine.stop();
  });

  it('an upload cut off part way retries, survives a server restart, and gets a fresh URL once the old one expired (MOB-ATT-06)', async () => {
    const p = await worker();
    const s = p.open();
    const ctx = boundMedia()!;
    const c = await caseOnDevice(s, 'cps', 'Brandt');
    const bytes = photoBytes(3, 64_000);
    const { attachmentId } = await media.storeFile(ctx, {
      caseRef: { kind: 'cps', id: c.id },
      owner: media.caseOwner(c.id),
      kind: 'scan',
      category: 'case-records',
      title: 'Signed shelter authorization',
      fileName: 'scan.pdf',
      contentType: 'application/pdf',
      bytes,
      preview: null,
      facts: { pageCount: 1 },
    });
    // CCWIS takes file.attach; the PUT to the upload URL is cut off.
    p.net.failUploads = 1;
    await s.engine.syncNow('manual');
    let att = (await attachments.getAttachment(s.db, attachmentId))!;
    expect(att.state).toBe('upload');
    expect((await summary(server)).documents.find((d) => d.id === attachmentId)).toMatchObject({ complete: false });
    expect(await p.session.unsentCount()).toBeGreaterThan(0);

    // The server restarts, and 16 minutes pass: the old 300-second URL has expired.
    await server.stop();
    await server.start();
    await server.admin('/switches', { clockOffsetMs: 16 * MIN });
    p.advance(16 * MIN);
    await s.engine.syncNow('network');
    att = (await attachments.getAttachment(s.db, attachmentId))!;
    expect(att.state).toBe('complete');
    expect((await summary(server)).documents.find((d) => d.id === attachmentId)).toMatchObject({ complete: true });
    expect(server.log.some((l) => /POST \/api\/v1\/mobile\/files\/[0-9a-f-]+\/upload-url 200$/.test(l))).toBe(true);
    expect(sha(await downloadAs(p, attachmentId))).toBe(sha(bytes));
    expect(await p.session.unsentCount()).toBe(0);
    s.engine.stop();
  });

  it('keeps a case document on the device over HTTP, sealed, and opens it offline (MOB-BRF-03)', async () => {
    const p = await worker();
    const s = p.open();
    const ctx = boundMedia()!;
    const deps = boundDocuments()!;
    const c = await caseOnDevice(s, 'cps', 'Calder');
    const docs = await listCaseDocuments(deps, 'cps', c.id);
    expect(docs.length).toBeGreaterThan(0);
    const clean = docs.find((d) => d.scanStatus === 'clean' && d.contentType === 'application/pdf')!;
    const kept = await keepDocument(ctx, deps, 'cps', c.id, clean);
    expect(kept.state).toBe('kept');
    await server.stop();
    try {
      const bytes = await readKept(ctx, clean.id);
      expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe('%PDF-');
      expect(sha(bytes)).toBe(clean.sha256);
    } finally {
      await server.start();
    }
    const pending = docs.find((d) => d.scanStatus === 'pending');
    if (pending) await expect(keepDocument(ctx, deps, 'cps', c.id, pending)).rejects.toBeTruthy();
    s.engine.stop();
  });
});

describe('assessments, approvals and signatures (MOB-FORM-01, -02, MOB-APPR-01, -02, MOB-SIG-01, -02)', () => {
  it('worker submits an assessment offline; supervisor approves it over HTTP; the worker sees it approved', async () => {
    const w = await worker();
    const ws = w.open();
    const calder = await caseOnDevice(ws, 'cps', 'Calder');
    const child = calder.data.people.find((x) => x.roles.includes('alleged-victim'))!;
    await server.admin('/switches', { offline: true });
    const id = await forms.startAssessment(ws.ctx, 'cps', calder.id, 'safety', { childPersonId: child.personId });
    await forms.saveAnswers(ws.ctx, id, { threatNone: true, decision: 'safe' });
    expect((await forms.submitAssessment(ws.ctx, id)).ok).toBe(true);
    await ws.engine.syncNow('submit');
    expect(ws.engine.getStatus().reachability).toBe('offline');
    await server.admin('/switches', { offline: false });
    await ws.engine.syncNow('network');
    expect((await forms.listCaseAssessments(ws.ctx, 'cps', calder.id)).find((a) => a.id === id)).toMatchObject({ status: 'submitted' });
    ws.engine.stop();

    const sup = livePhone(server, { username: 'supervisor1' });
    const ss = await sup.firstUse();
    const inbox = await approvals.listInbox(ss.ctx);
    const row = inbox.find((i) => i.title.startsWith('Safety assessment') && i.title.includes(calder.data.caseNumber))!;
    expect(row).toBeTruthy();
    // Offline, the decision is refused before anything is sent (MOB-APPR-02).
    await server.admin('/switches', { offline: true });
    const offline = await approvals.decide(ss.ctx, ss.api, row.id, 'approve');
    expect(offline.ok).toBe(false);
    await server.admin('/switches', { offline: false });
    // A return needs a note, before and at CCWIS.
    const noNote = await approvals.decide(ss.ctx, ss.api, row.id, 'return', '   ');
    expect(noNote).toMatchObject({ ok: false, reason: 'invalid' });
    expect(await approvals.decide(ss.ctx, ss.api, row.id, 'approve')).toEqual({ ok: true, decision: 'approve' });
    // Deciding again with the old version: CCWIS says it was already decided.
    const again = await ss.api.decideApproval(row, 'approve').then(
      () => null,
      (e: { status?: number; body?: { code?: string } }) => e,
    );
    expect(again?.status).toBe(422);
    expect(again?.body?.code).toBe('INVALID_TRANSITION');
    ss.engine.stop();

    await w.activate();
    const next = w.restart();
    await next.start();
    await next.unlockWithPin('284913');
    await w.open().engine.syncNow('foreground');
    expect((await forms.listCaseAssessments(w.open().ctx, 'cps', calder.id)).find((a) => a.id === id)).toMatchObject({ status: 'approved', editable: false });
    w.open().engine.stop();
  });

  it('captures signatures offline in signing order; CCWIS records them at sync (MOB-SIG-01, -02)', async () => {
    const p = await worker();
    const s = p.open();
    const okafor = await caseOnDevice(s, 'service', 'Okafor');
    const [env] = await signatures.listEnvelopes(s.ctx, 'service', okafor.id);
    expect(env).toBeTruthy();
    const order = env!.signers.filter((x) => x.status === 'next' || x.status === 'waiting');
    expect(order.length).toBeGreaterThan(0);
    await server.admin('/switches', { offline: true });
    const first = order[0]!;
    const base = { caseKind: 'service' as const, caseId: okafor.id, envelopeId: env!.id, identityCheck: 'photo-id', attested: true };
    if (order[1]) {
      const early = await signatures.captureSignature(s.ctx, { ...base, signerId: order[1].signerId, method: 'typed', typedName: order[1].name });
      expect(early).toMatchObject({ ok: false, message: `${first.name} signs next.` });
    }
    expect((await signatures.captureSignature(s.ctx, { ...base, signerId: first.signerId, method: 'typed', typedName: first.name })).ok).toBe(true);
    await server.admin('/switches', { offline: false });
    await s.engine.syncNow('network');
    const [after] = await signatures.listEnvelopes(s.ctx, 'service', okafor.id);
    expect(after!.signers.find((x) => x.signerId === first.signerId)!.status).toBe('signed');
    expect((await outbox.counts(s.db)).unsent).toBe(0);
    s.engine.stop();
  });
});

describe('visit safety and alerts (MOB-SAFE-01..03, MOB-GEO-01, MOB-NOTE-01..03)', () => {
  it('check-in with location sharing, points while the visit runs, check-out; CCWIS holds all of it', async () => {
    const p = await worker();
    const s = p.open();
    const c = await caseOnDevice(s, 'cps', 'Calder');
    const dev = safetyDevice()!;
    const r = await checkIn(s.ctx, { caseKind: 'cps', caseId: c.id, expectedMinutes: 45, shareLocation: true }, { tracker: dev.tracker, reminders: dev.reminders });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(p.device.trackingFor).toBe(r.checkId);
    expect(p.device.reminders).toHaveLength(1);
    const sink = dev.sink;
    const now = s.clock.now();
    await sink.deliver([
      { time: now + 1000, latitude: 39.78, longitude: -89.65, accuracy: 9 },
      { time: now + 2000, latitude: 39.781, longitude: -89.651, accuracy: 8 },
    ]);
    await s.engine.syncNow('manual');
    const out = await checkOut(s.ctx, r.checkId, { tracker: dev.tracker, reminders: dev.reminders });
    expect(out.ok).toBe(true);
    expect(p.device.trackingFor).toBeNull();
    expect(p.device.cancelled).toContain('reminder-1');
    await s.engine.syncNow('manual');
    const held = await server.admin<{ checks: { id: string; checkedOutAt: string | null; points: unknown[] }[] }>('/safety/checks');
    const check = held.checks.find((x) => x.id === r.checkId)!;
    expect(check.checkedOutAt).toBeTruthy();
    expect(check.points.length).toBeGreaterThanOrEqual(2);
    expect((await outbox.counts(s.db)).unsent).toBe(0);
    s.engine.stop();
  });

  it('an overdue visit and an emergency alert the supervisor, with a "New item" push and no case data (MOB-SAFE-01, -02, MOB-SEC-05)', async () => {
    const sup = livePhone(server, { username: 'supervisor1' });
    const ss = await sup.firstUse();
    ss.engine.stop();
    const supToken = sup.device.pushToken;
    const p = await worker();
    const s = p.open();
    const c = await caseOnDevice(s, 'cps', 'Brandt');
    const dev = safetyDevice()!;
    await server.admin('/switches', { offline: true });
    const r = await checkIn(s.ctx, { caseKind: 'cps', caseId: c.id, expectedMinutes: 1, shareLocation: false }, { tracker: dev.tracker, reminders: dev.reminders });
    expect(r.ok).toBe(true);
    p.device.lastKnown = { time: s.clock.now(), latitude: 39.7, longitude: -89.6, accuracy: 12 };
    const em = await startEmergency(s.ctx, { launcher: dev.launcher, locator: dev.locator }, '911');
    expect(em).toMatchObject({ ok: true, dialed: true, locationQueued: true });
    expect(p.device.dialled).toEqual(['911']);
    // Two minutes later the device reconnects: the overdue check-in and the emergency reach CCWIS first.
    await server.admin('/switches', { offline: false, clockOffsetMs: 2 * MIN });
    p.advance(2 * MIN);
    await s.engine.syncNow('network');
    const pushes = (await server.admin<{ pushes: { token: string; body: string; data: object; priority: string }[] }>('/alerts/pushes')).pushes.filter((x) => x.token === supToken);
    expect(pushes.length).toBeGreaterThanOrEqual(2);
    for (const x of pushes) {
      expect(x.body).toBe('New item');
      expect(x.data).toEqual({});
    }
    expect(pushes.some((x) => x.priority === 'high')).toBe(true);
    // Directions hand the visit address (only) to the maps app and log it.
    const opened = await openDirections(s.ctx, { launcher: dev.launcher, platform: 'android' }, { caseKind: 'cps', caseId: c.id, address: '12 Elm St, Springfield' });
    expect(opened).toBeTruthy();
    expect(p.device.opened.at(-1)).toMatch(/^geo:0,0\?q=/);
    s.engine.stop();
  });

  it('a new assignment pushes "New item"; opening it syncs and shows the alert; a new push token is registered (MOB-NOTE-01, -02)', async () => {
    const p = await worker();
    const s = p.open();
    const sum = await summary(server);
    const other = sum.cases.find((x) => x.label.startsWith('Lindqvist'))!;
    const before = await unreadCount(s.db);
    const assigned = await server.admin<{ pushes: { token: string; body: string }[] }>('/alerts/assign', { caseKind: 'cps', caseId: other.id, to: 'worker1' });
    expect(assigned.pushes.some((x) => x.token === p.device.pushToken && x.body === 'New item')).toBe(true);
    // The worker opens the push: the app syncs, then opens the alert.
    p.openNotification({});
    for (let i = 0; i < 40 && p.device.navigated.length === 0; i++) await settle(50);
    expect(p.device.navigated.at(-1)).toMatch(/^\/alerts/);
    expect(await unreadCount(s.db)).toBe(before + 1);
    expect((await listAlerts(s.db))[0]!.subject).toContain(other.caseNumber);
    // The case itself arrived with the sync.
    expect((await caseOnDevice(s, 'cps', 'Lindqvist')).id).toBe(other.id);

    p.rotatePushToken('fcm-rotated-token');
    for (let i = 0; i < 20; i++) await settle(25);
    const devices = await server.admin<{ devices: { deviceId: string }[] }>('/summary');
    expect(devices.devices.some((d) => d.deviceId === s.ctx.deviceId)).toBe(true);
    const again = await server.admin<{ pushes: { token: string }[] }>('/alerts/assign', { caseKind: 'cps', caseId: other.id, to: 'worker1' });
    expect(again.pushes.some((x) => x.token === 'fcm-rotated-token')).toBe(true);
    s.engine.stop();
  });
});
