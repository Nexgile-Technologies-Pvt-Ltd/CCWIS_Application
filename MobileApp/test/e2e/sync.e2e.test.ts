import * as brief from '../../src/core/db/repos/briefcase';
import * as contacts from '../../src/core/db/repos/contacts';
import * as outbox from '../../src/core/db/repos/outbox';
import { textToRichNote } from '../../src/core/domain/contact-note-rules';
import { addCase, caseEntityType, myDay, removeCase, searchCcwis, searchOnDevice } from '../../src/services/briefcase';
import { recordViewed } from '../../src/services/audit';
import { caseSummary, personSummary } from '../../src/services/summary';
import * as visits from '../../src/services/contacts';
import { listItems } from '../../src/services/sync-center';
import { caseOnDevice, MIN, recordVisit, serverAudit, summary, visitDraft } from './flows';
import { httpOidc } from './http-oidc';
import { DEV_PASSWORD, livePhone, type LivePhone } from './live-phone';
import { startLiveServer, type LiveServer } from './live-server';

/**
 * Briefcase, case summary, search, visit notes and the sync engine end to end (MOB-CASE-01..04,
 * MOB-BRF-01..05, MOB-SUM-01..06, MOB-VIS-01..07, MOB-SYNC-01..08) over real HTTP to the stand-in CCWIS
 * server process: a stopped server, dropped connections, slow answers, timeouts, server errors,
 * oversized batches, a server restart, conflicts and lost access.
 */
jest.setTimeout(120_000);

let server: LiveServer;
let p: LivePhone;

beforeAll(async () => {
  server = await startLiveServer();
});
afterAll(async () => {
  await server.dispose();
});
beforeEach(async () => {
  p = livePhone(server);
  await p.firstUse();
});
afterEach(async () => {
  p.session.backgroundSession()?.engine.stop();
  await server.admin('/switches', { offline: false, latencyMs: 0, clockOffsetMs: 0, serverErrors: false, loseResponses: 0, refuseNextNote: false });
  await server.admin('/settings', { requestTimeoutSeconds: 30, batchMaxCommands: 25 });
});

describe('briefcase, My Day, summary and search (MOB-CASE, MOB-BRF, MOB-SUM)', () => {
  it('My Day lists every eligible case with what is due and the worker’s figures, from the briefcase CCWIS sent', async () => {
    const s = p.open();
    const day = await myDay(s.ctx);
    const sum = await summary(server);
    const eligible = sum.cases.filter((c) => c.worker === 'worker1' && c.status === 'open');
    expect(day.cases.length).toBeGreaterThan(0);
    expect(day.cases.length).toBeLessThanOrEqual(eligible.length);
    expect(day.figures.openCases).toBe(day.cases.length);
    for (const c of day.cases) {
      expect(Date.parse(c.expiresAt)).toBeGreaterThan(Date.parse(c.refreshedAt));
      expect(c.unsent).toBe(0);
    }
    // Restricted, sealed, closed and other workers' cases never reach the device.
    const held = new Set(day.cases.map((c) => c.caseNumber));
    for (const c of sum.cases.filter((x) => x.label.startsWith('Stone') || x.label.startsWith('Price') || x.label.startsWith('Lindqvist') || x.label.startsWith('Achterberg')))
      expect(held.has(c.caseNumber)).toBe(false);
  });

  it('MOB-GEO-02 (C19): what is due carries where its home is; a confidential address has no location', async () => {
    const s = p.open();
    const day = await myDay(s.ctx);
    const calder = day.due.filter((d) => d.caseLabel.startsWith('Calder'));
    expect(calder.length).toBeGreaterThan(0);
    for (const d of calder) expect(d.home).toEqual({ latitude: 39.799, longitude: -89.644 });
    const stored = await brief.listCases(s.ctx.db);
    const confidential = stored.flatMap((c) => c.data.people.flatMap((x) => x.addresses ?? [])).filter((a) => a.confidential);
    expect(confidential.length).toBeGreaterThan(0);
    for (const a of confidential) expect(a.latitude ?? null).toBeNull();
  });

  it('opens a case summary and a person offline, and audits the views at the next sync (MOB-SUM-01..06)', async () => {
    const s = p.open();
    const c = await caseOnDevice(s, 'cps', 'Calder');
    await server.stop();
    try {
      // What the case and person screens read and log (CaseSummary.tsx, person/[id].tsx).
      const view = await caseSummary(s.ctx, 'cps', c.id);
      expect(view!.stored.data.caseNumber).toBe(c.data.caseNumber);
      expect(view!.notes.length).toBeGreaterThanOrEqual(0);
      await recordViewed(s.ctx, caseEntityType('cps'), c.id, { kind: 'cps', id: c.id });
      const personId = c.data.people[0]!.personId;
      const person = await personSummary(s.ctx, personId);
      expect(person!.cases.map((x) => x.id)).toContain(c.id);
      await recordViewed(s.ctx, 'person', personId, { kind: 'cps', id: c.id });
    } finally {
      await server.start();
    }
    await s.engine.syncNow('network');
    const audit = await serverAudit(server);
    expect(audit.some((a) => a.action === 'mobile.record.viewed' && a.entityId === c.id && a.deviceId === s.ctx.deviceId)).toBe(true);
    expect((await outbox.counts(s.db)).unsent).toBe(0);
  });

  it('searches on the device offline and in CCWIS online, marking hits already on the device (MOB-CASE-03)', async () => {
    const s = p.open();
    const c = await caseOnDevice(s, 'cps', 'Calder');
    const person = c.data.people[0]!.person!;
    expect((await searchOnDevice(s.ctx, person.familyName)).map((x) => x.id)).toContain(c.id);
    expect((await searchOnDevice(s.ctx, c.data.caseNumber)).map((x) => x.id)).toEqual([c.id]);
    expect(await searchOnDevice(s.ctx, 'z')).toEqual([]);
    const online = await searchCcwis(s.ctx, s.api, 'Calder');
    expect(online.ok).toBe(true);
    if (online.ok) {
      const hit = online.hits.find((h) => h.type === 'case' && h.id === c.id);
      expect(hit).toMatchObject({ onDevice: true });
    }
    await server.admin('/switches', { offline: true });
    expect(await searchCcwis(s.ctx, s.api, 'Calder')).toEqual({ ok: false, message: 'CCWIS is not reachable. Try again when connected.' });
    await server.admin('/switches', { offline: false });
    // The search is logged for the CCWIS audit trail; it must reach CCWIS, not wait in Needs attention.
    await s.engine.syncNow('manual');
    expect(s.engine.getStatus().counts).toMatchObject({ unsent: 0, attention: 0 });
    // Nothing at all is left unsent, audit events included, so the worker can still sign out (MOB-AUTH-05).
    expect(await outbox.allUnsentCount(s.db)).toBe(0);
    expect(await p.session.unsentCount()).toBe(0);
  });

  it('a supervisor adds a readable case, is refused a restricted one, and removes only what they added (MOB-BRF-02)', async () => {
    p.open().engine.stop();
    const sup = livePhone(server, { username: 'supervisor1' });
    const s = await sup.firstUse();
    const sum = await summary(server);
    const other = sum.cases.find((c) => c.label.startsWith('Lindqvist'))!;
    const restricted = sum.cases.find((c) => c.label.startsWith('Stone'))!;
    expect(await brief.getCase(s.db, 'cps', other.id)).toBeNull();
    expect(await addCase(s.ctx, s.api, 'cps', other.id)).toEqual({ ok: true });
    expect((await brief.getCase(s.db, 'cps', other.id))!.addedByWorker).toBe(true);
    // The next pull keeps it (CCWIS now lists it in this user's briefcase).
    await s.engine.syncNow('manual');
    expect(await brief.getCase(s.db, 'cps', other.id)).not.toBeNull();
    const refused = await addCase(s.ctx, s.api, 'cps', restricted.id);
    expect(refused).toEqual({ ok: false, message: 'Case not found.' });
    expect(await removeCase(s.ctx, s.api, 'cps', other.id)).toEqual({ ok: true });
    expect(await brief.getCase(s.db, 'cps', other.id)).toBeNull();
    await s.engine.syncNow('manual');
    expect(await brief.getCase(s.db, 'cps', other.id)).toBeNull();
    s.engine.stop();
    await p.activate();
  });
});

describe('visit notes through the sync engine (MOB-VIS, MOB-SYNC)', () => {
  it('records offline while CCWIS is down, then sends with its contact number once the server process is back', async () => {
    const s = p.open();
    await server.stop();
    let id: string;
    try {
      ({ id } = await recordVisit(s, 'cps', 'Calder'));
      await s.engine.syncNow('submit');
      const st = s.engine.getStatus();
      expect(st.reachability).toBe('offline');
      expect(st.counts.unsent).toBe(1);
      expect(st.nextAttemptAt).not.toBeNull();
      const [item] = await listItems(s.ctx, { lowBandwidth: false });
      expect(item).toMatchObject({ label: 'Visit note', state: 'queued', stateLabel: 'Waiting to send' });
    } finally {
      await server.start();
    }
    await s.engine.syncNow('network');
    const note = (await contacts.getContact(s.db, id))!;
    expect(note.state).toBe('synced');
    expect(note.contactNumber).toMatch(/^CN-\d{6}$/);
    const [item] = await listItems(s.ctx, { lowBandwidth: false });
    expect(item).toMatchObject({ state: 'applied', stateLabel: 'In CCWIS', ccwisId: note.contactNumber });
    // CCWIS's audit names this device and the capture time (MOB-SEC-08).
    const audit = await serverAudit(server);
    expect(audit.find((a) => a.action === 'mobile.contact.record' && a.deviceId === s.ctx.deviceId)).toBeTruthy();
  });

  it('a connection dropped after CCWIS applied the batch is settled by the duplicate answer, never twice', async () => {
    const s = p.open();
    const { id } = await recordVisit(s, 'service', 'Okafor');
    await server.admin('/switches', { loseResponses: 1 });
    await s.engine.syncNow('submit');
    expect(s.engine.getStatus().reachability).toBe('offline');
    expect((await contacts.getContact(s.db, id))!.state).toBe('queued');
    await s.engine.syncNow('retry');
    const [item] = await outbox.listForRecord(s.db, id);
    expect(item!.state).toBe('applied');
    expect(item!.result).toMatchObject({ result: 'duplicate' });
    const before = (await summary(server)).contacts;
    await s.engine.syncNow('manual');
    expect((await summary(server)).contacts).toBe(before);
  });

  it('a request that times out on a slow network is sent again and CCWIS answers duplicate', async () => {
    const s = p.open();
    await server.admin('/settings', { requestTimeoutSeconds: 1 });
    await s.engine.syncNow('sign-in'); // the device picks up the new timeout from bootstrap
    const { id } = await recordVisit(s, 'cps', 'Brandt');
    await server.admin('/switches', { latencyMs: 1600 });
    await s.engine.syncNow('submit');
    const [waiting] = await outbox.listForRecord(s.db, id);
    expect(waiting!.state).toBe('queued');
    // A timeout is the network's fault, not the item's: no attempt counted.
    expect(waiting!.attempts).toBe(0);
    await new Promise((r) => setTimeout(r, 2000)); // CCWIS finishes the slow request on its side
    await server.admin('/switches', { latencyMs: 0 });
    await s.engine.syncNow('retry');
    const [done] = await outbox.listForRecord(s.db, id);
    expect(done!.state).toBe('applied');
    expect(done!.result).toMatchObject({ result: 'duplicate' });
  });

  it('server errors retry with backoff and show the support reference after five attempts', async () => {
    const s = p.open();
    const { id } = await recordVisit(s, 'cps', 'Calder');
    await server.admin('/switches', { serverErrors: true });
    let shift = 0;
    const later = async () => {
      // Each retry waits for its time: move CCWIS's clock and the device's past it (backoff is at most 15 min).
      shift += 16 * MIN;
      p.advance(16 * MIN);
      await server.admin('/switches', { clockOffsetMs: shift });
    };
    for (let i = 0; i < 5; i++) {
      await later();
      await s.engine.syncNow('retry');
    }
    const [item] = await outbox.listForRecord(s.db, id);
    expect(item!.state).toBe('queued');
    expect(item!.attempts).toBe(5);
    const [view] = await listItems(s.ctx, { lowBandwidth: false });
    expect(view!.message).toBe('CCWIS could not take this yet. It will try again.');
    expect(view!.reference).toBeTruthy();
    await server.admin('/switches', { serverErrors: false });
    await later();
    await s.engine.syncNow('retry');
    expect((await outbox.listForRecord(s.db, id))[0]!.state).toBe('applied');
  });

  it('never sends more than 25 commands per request, whatever the agency setting says (API contract §8)', async () => {
    const s = p.open();
    await server.admin('/settings', { batchMaxCommands: 40 });
    try {
      await s.engine.syncNow('sign-in');
      const ids: string[] = [];
      for (let i = 0; i < 30; i++) ids.push((await recordVisit(s, 'cps', 'Calder', { startAgoMin: 120 + i, notes: `Visit ${i}` })).id);
      const before = server.log.length;
      await s.engine.syncNow('submit');
      const states = await Promise.all(ids.map(async (id) => (await outbox.listForRecord(s.db, id))[0]!));
      expect(states.every((x) => x.state === 'applied' && x.attempts === 0)).toBe(true);
      const posts = server.log.slice(before).filter((l) => / POST \/api\/v1\/mobile\/commands \d+$/.test(l));
      expect(posts.length).toBeGreaterThanOrEqual(2);
      expect(posts.some((l) => l.endsWith(' 413'))).toBe(false);
    } finally {
      await server.admin('/settings', { batchMaxCommands: 25 });
    }
  });

  it('when CCWIS answers 413, sends the same commands again at once in smaller batches, in the same sync', async () => {
    const s = p.open();
    // CCWIS (or a gateway in front of it) takes fewer commands per request than the agency setting.
    await server.admin('/switches', { maxCommandsPerRequest: 6 });
    try {
      const ids: string[] = [];
      for (let i = 0; i < 20; i++) ids.push((await recordVisit(s, 'cps', 'Calder', { startAgoMin: 300 + i, notes: `Visit ${i}` })).id);
      const before = server.log.length;
      await s.engine.syncNow('submit');
      const posts = server.log.slice(before).filter((l) => / POST \/api\/v1\/mobile\/commands \d+$/.test(l));
      expect(posts[0]).toMatch(/ 413$/);
      const states = await Promise.all(ids.map(async (id) => (await outbox.listForRecord(s.db, id))[0]!));
      // All sent in this one sync, with no attempt counted and no backoff.
      expect(states.map((x) => [x.state, x.attempts])).toEqual(ids.map(() => ['applied', 0]));
      expect(s.engine.getStatus().counts.unsent).toBe(0);
      // The next sync starts at the size CCWIS took.
      const more: string[] = [];
      for (let i = 0; i < 8; i++) more.push((await recordVisit(s, 'cps', 'Calder', { startAgoMin: 400 + i, notes: `Later visit ${i}` })).id);
      const mark = server.log.length;
      await s.engine.syncNow('submit');
      const next = server.log.slice(mark).filter((l) => / POST \/api\/v1\/mobile\/commands \d+$/.test(l));
      expect(next.some((l) => l.endsWith(' 413'))).toBe(false);
      for (const id of more) expect((await outbox.listForRecord(s.db, id))[0]!.state).toBe('applied');
    } finally {
      await server.admin('/switches', { maxCommandsPerRequest: 25 });
    }
  });

  it('keeps a refused note with CCWIS’s message beside the field, then sends the fix as a new command', async () => {
    const s = p.open();
    const { id } = await recordVisit(s, 'cps', 'Calder');
    await server.admin('/switches', { refuseNextNote: true });
    await s.engine.syncNow('submit');
    let note = (await contacts.getContact(s.db, id))!;
    expect(note.state).toBe('attention');
    expect(note.errors).toEqual([{ field: 'notes', code: 'REQUIRED', message: 'Write the notes.' }]);
    const [view] = await listItems(s.ctx, { lowBandwidth: false });
    expect(view).toMatchObject({ state: 'attention', message: 'Fill in the required fields of the note. Open it to fix it and send again.', details: [{ field: 'notes', message: 'Write the notes.' }] });
    expect(s.engine.getStatus().counts.attention).toBe(1);
    await visits.saveDraft(s.ctx, id, { ...note.draft!, notes: textToRichNote('Fixed notes') });
    expect((await visits.submitVisit(s.ctx, id)).ok).toBe(true);
    await s.engine.syncNow('submit');
    note = (await contacts.getContact(s.db, id))!;
    expect(note.state).toBe('synced');
    expect((await outbox.listForRecord(s.db, id)).map((i) => i.state)).toEqual(['superseded', 'applied']);
    expect(s.engine.getStatus().counts.attention).toBe(0);
  });

  it('corrects a sent note inside the window; a change made in CCWIS meanwhile is settled field by field (MOB-VIS-07, MOB-SYNC-05)', async () => {
    const s = p.open();
    const { id } = await recordVisit(s, 'cps', 'Calder');
    await s.engine.syncNow('submit');
    expect((await contacts.getContact(s.db, id))!.state).toBe('synced');
    // Someone edits the note's travel time in CCWIS.
    await server.admin(`/contacts/${id}/edit`, { travelMinutes: 45 });
    // The worker corrects the location offline, without having pulled CCWIS's change.
    await visits.beginCorrection(s.ctx, id);
    const draft = (await contacts.getContact(s.db, id))!.draft!;
    await visits.saveDraft(s.ctx, id, { ...draft, locationCode: 'school' });
    expect((await visits.submitVisit(s.ctx, id)).ok).toBe(true);
    await s.engine.syncNow('submit');
    const failed = (await outbox.listForRecord(s.db, id)).at(-1);
    expect(failed).toMatchObject({ type: 'contact.update', state: 'attention', reason: 'conflict' });
    // Only the device changed the location and only CCWIS changed travel: settled without a choice.
    const k = await visits.prepareConflict(s.ctx, id);
    expect(k!.state).toBe('resolved');
    await s.engine.syncNow('submit');
    const note = (await contacts.getContact(s.db, id))!;
    expect(note.state).toBe('synced');
    expect(note.server!.locationCode).toBe('school');
    expect(note.server!.travelMinutes).toBe(45);
  });

  it('a note on a case reassigned while offline needs attention with "access lost"; other cases keep sending (MOB-BRF-05)', async () => {
    const s = p.open();
    const calder = await caseOnDevice(s, 'cps', 'Calder');
    const a = await recordVisit(s, 'cps', 'Calder');
    const b = await recordVisit(s, 'service', 'Okafor');
    await server.admin(`/cases/cps/${calder.id}/reassign`, { to: 'worker2' });
    await s.engine.syncNow('submit');
    const [lost] = await outbox.listForRecord(s.db, a.id);
    expect(lost).toMatchObject({ state: 'attention', reason: 'access-lost' });
    expect((await outbox.listForRecord(s.db, b.id))[0]!.state).toBe('applied');
    const view = (await listItems(s.ctx, { lowBandwidth: false })).find((i) => i.recordId === a.id)!;
    expect(view.message).toBe('You can no longer work on this case. Your supervisor has your note.');
    // The case is kept while its unsent work is on the device, marked for removal.
    const held = await brief.getCase(s.db, 'cps', calder.id);
    expect(held?.removalPending).toBe('reassigned');
    const audit = await serverAudit(server);
    expect(audit.some((x) => x.action === 'mobile.exception-queued')).toBe(true);
    // Give the case back for the other tests.
    await server.admin(`/cases/cps/${calder.id}/reassign`, { to: 'worker1' });
  });

  it('a code retired in CCWIS while offline refuses the note at the field named (Project Documentation §8.6)', async () => {
    const s = p.open();
    const c = await caseOnDevice(s, 'cps', 'Calder');
    const id = await visits.newVisit(s.ctx, 'cps', c.id);
    await visits.saveDraft(s.ctx, id, { ...visitDraft(s, 'cps', c.data.people.map((x) => x.personId)), locationCode: 'school' });
    expect((await visits.submitVisit(s.ctx, id)).ok).toBe(true);
    await server.admin('/reference/contact-location/retire', { code: 'school' });
    await s.engine.syncNow('submit');
    const note = (await contacts.getContact(s.db, id))!;
    expect(note.state).toBe('attention');
    expect(note.errors?.[0]).toMatchObject({ field: 'locationCode', code: 'UNKNOWN_CODE' });
    // The pull brought the new table version: the code is no longer offered.
    expect((await brief.getRefData(s.db, 'contact-location'))!.values.map((v) => v.key)).not.toContain('school');
  });

  it('stamps visits with CCWIS time when the device clock is 10 minutes fast, and warns (Spec tech §12.3)', async () => {
    p.advance(10 * MIN);
    const s = p.open();
    await s.engine.syncNow('foreground');
    const st = s.engine.getStatus();
    expect(Math.round(st.clockOffsetMs / MIN)).toBe(-10);
    expect(st.clockWarning).toBe(true);
    expect(Math.abs(s.clock.now() - Date.now())).toBeLessThan(5000);
    const { id } = await recordVisit(s, 'cps', 'Calder', { startAgoMin: 40 });
    await s.engine.syncNow('submit');
    expect((await contacts.getContact(s.db, id))!.state).toBe('synced');
  });

  it('CCWIS data and the device session survive a server restart (the state file)', async () => {
    const s = p.open();
    const { id } = await recordVisit(s, 'cps', 'Calder');
    await s.engine.syncNow('submit');
    const before = await summary(server);
    await server.stop();
    await server.start();
    const after = await summary(server);
    expect(after.contacts).toBe(before.contacts);
    // Tokens survived too: no sign-in needed.
    await s.engine.syncNow('foreground');
    expect(s.engine.getStatus()).toMatchObject({ reachability: 'online', blocked: null });
    expect((await contacts.getContact(s.db, id))!.state).toBe('synced');
  });
  it('removes a case CCWIS closed once its unsent note has gone (MOB-BRF-05)', async () => {
    const s = p.open();
    const brandt = await caseOnDevice(s, 'cps', 'Brandt');
    await server.admin('/switches', { offline: true });
    const a = await recordVisit(s, 'cps', 'Brandt');
    await s.engine.syncNow('submit');
    await server.admin('/switches', { offline: false });
    // CCWIS closes the case after the note reached it.
    await s.engine.syncNow('network');
    expect((await outbox.listForRecord(s.db, a.id))[0]!.state).toBe('applied');
    await server.admin(`/cases/cps/${brandt.id}/close`, {});
    await s.engine.syncNow('interval');
    expect(await brief.getCase(s.db, 'cps', brandt.id)).toBeNull();
    expect(await contacts.getContact(s.db, a.id)).toBeNull();
  });
});

describe('the HTTP contract as the app relies on it (API contract §2, §8)', () => {
  const api = (path: string, init: RequestInit = {}) => fetch(`${server.origin}/api/v1${path}`, init);

  it('answers 401 with the CCWIS error body and echoes a valid correlation id', async () => {
    const res = await api('/mobile/ping', { headers: { 'x-correlation-id': 'abcd1234-ok' } });
    expect(res.status).toBe(401);
    expect(res.headers.get('x-correlation-id')).toBe('abcd1234-ok');
    expect(await res.json()).toEqual({ code: 'UNAUTHENTICATED', message: 'Sign in again.', details: [], correlationId: 'abcd1234-ok' });
    const bad = await api('/mobile/ping', { headers: { 'x-correlation-id': 'bad id!' } });
    expect(bad.headers.get('x-correlation-id')).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('refuses a body that is not JSON, a batch that is not a list, too many commands and an unknown route, each with the error body', async () => {
    // A separate sign-in, so the phone's own rotating refresh token is left alone.
    const other = httpOidc(`${server.origin}/realms/ccwis`, () => ({ username: 'worker1', password: DEV_PASSWORD }));
    const signed = await other.signIn();
    if (!signed.ok) throw new Error(signed.message);
    const headers = (extra: Record<string, string> = {}) => ({ authorization: `Bearer ${signed.tokens.accessToken}`, ...extra });
    const notJson = await api('/mobile/commands', { method: 'POST', headers: headers({ 'content-type': 'application/json' }), body: '{oops' });
    expect(notJson.status).toBe(422);
    expect(await notJson.json()).toMatchObject({ code: 'VALIDATION_FAILED', message: 'The request body is not JSON.' });
    const notList = await api('/mobile/commands', { method: 'POST', headers: headers({ 'content-type': 'application/json' }), body: '{"commands":{}}' });
    expect(notList.status).toBe(422);
    const tooMany = await api('/mobile/commands', {
      method: 'POST',
      headers: headers({ 'content-type': 'application/json' }),
      body: JSON.stringify({ commands: Array.from({ length: 26 }, () => ({})) }),
    });
    expect(tooMany.status).toBe(413);
    const nowhere = await api('/mobile/nowhere', { headers: headers() });
    expect(nowhere.status).toBe(404);
    expect(await nowhere.json()).toMatchObject({ code: 'NOT_FOUND' });
    const envelope = await api('/mobile/commands', {
      method: 'POST',
      headers: headers({ 'content-type': 'application/json' }),
      body: JSON.stringify({ commands: [{ commandId: 'not-a-uuid', type: 'contact.record' }] }),
    });
    expect(envelope.status).toBe(200);
    expect(((await envelope.json()) as { results: { result: string }[] }).results[0]!.result).toBe('rejected');
  });
});
