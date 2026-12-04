import { StandInServer } from './stand-in-ccwis/src/server';
import * as brief from '../src/core/db/repos/briefcase';
import * as contacts from '../src/core/db/repos/contacts';
import * as outbox from '../src/core/db/repos/outbox';
import * as conflictRepo from '../src/core/db/repos/conflicts';
import { getMeta } from '../src/core/db/repos/meta';
import { textToRichNote, type ContactDraft } from '../src/core/domain/contact-note-rules';
import * as visits from '../src/services/contacts';
import { createDevice, sw, type TestDevice } from './device';

const MIN = 60_000;

function cpsCase(server: StandInServer, family: string) {
  const c = server.state.cases.find((x) => x.kind === 'cps' && x.caseLabel.startsWith(family));
  if (!c) throw new Error(family);
  return c;
}

/** A complete, valid home visit on a CPS case, as a worker fills it in. */
function homeVisit(dev: TestDevice, people: string[], startAgoMin = 60): ContactDraft {
  const now = dev.clock.now();
  return {
    type: 'home-visit',
    purposes: ['cps'],
    occurredAt: new Date(now - startAgoMin * MIN).toISOString(),
    endedAt: new Date(now - (startAgoMin - 30) * MIN).toISOString(),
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
    notes: textToRichNote('Saw the child at home.\n- Child appeared well\n- Discussed safety plan'),
  };
}

async function capture(dev: TestDevice, kind: 'cps' | 'service', caseId: string, draft: ContactDraft) {
  const id = await visits.newVisit(dev.ctx, kind, caseId);
  await visits.saveDraft(dev.ctx, id, draft);
  return id;
}

describe('sync against the stand-in CCWIS', () => {
  let server: StandInServer;
  let dev: TestDevice;

  beforeEach(async () => {
    server = new StandInServer();
    dev = await createDevice(server);
    await dev.engine.syncNow('sign-in');
  });

  afterEach(() => dev.engine.stop());

  it('loads the eligible briefcase on first sync (MOB-BRF-01, Spec tech §5.1)', async () => {
    const cases = await brief.listCases(dev.db);
    expect(cases.map((c) => c.data.caseLabel).sort()).toEqual(['Brandt family', 'Calder family', 'Haddad family', 'Okafor family']);
    // The note older than the 90-day history window is not on the device.
    const okafor = cases.find((c) => c.data.caseLabel === 'Okafor family')!;
    const notes = await contacts.listContacts(dev.db, 'service', okafor.id);
    expect(notes).toHaveLength(1);
    expect(notes[0]!.server!.pinned).toBe(true);
    expect((await brief.getRefData(dev.db, 'contact-type'))!.values.map((v) => v.key)).toContain('initial-face-to-face');
    expect(await getMeta(dev.db, 'time_zone')).toBe('America/Chicago');
    expect(dev.engine.getStatus().reachability).toBe('online');
    expect(dev.engine.getStatus().lastSyncAt).not.toBeNull();
  });

  it('records a visit offline and sends it when CCWIS answers (MOB-SYNC-01..03)', async () => {
    const c = cpsCase(server, 'Calder');
    const people = c.people.map((p) => p.personId);
    await sw(server, '/switches', { offline: true });
    const id = await capture(dev, 'cps', c.id, homeVisit(dev, people));
    const r = await visits.submitVisit(dev.ctx, id);
    expect(r.ok).toBe(true);
    await dev.engine.syncNow('submit');
    expect(dev.engine.getStatus().reachability).toBe('offline');
    expect((await contacts.getContact(dev.db, id))!.state).toBe('queued');
    expect(dev.engine.getStatus().counts.unsent).toBe(1);

    await sw(server, '/switches', { offline: false });
    await dev.engine.syncNow('network');
    const note = (await contacts.getContact(dev.db, id))!;
    expect(note.state).toBe('synced');
    expect(note.contactNumber).toMatch(/^CN-/);
    // The pull brought CCWIS's own copy, with author and edit window.
    expect(note.server?.id).toBe(id);
    expect(note.server?.editable).toBe(true);
    const row = server.state.contacts.find((x) => x.id === id)!;
    expect(row.type).toBe('home-visit');
    expect(row.narrative).toContain('Child appeared well');
    // The audit entry names the device (MOB-SEC-08).
    expect(server.state.audit.some((a) => a.entityId === c.id && a.deviceId === dev.deviceId && a.action === 'mobile.contact.record')).toBe(true);
    expect(dev.engine.getStatus().counts.unsent).toBe(0);
  });

  it('keeps a refused note in Needs attention with the server message, then sends the fix (MOB-SYNC-03)', async () => {
    const c = cpsCase(server, 'Calder');
    const id = await capture(dev, 'cps', c.id, homeVisit(dev, c.people.map((p) => p.personId)));
    await sw(server, '/switches', { refuseNextNote: true });
    await visits.submitVisit(dev.ctx, id);
    await dev.engine.syncNow('submit');
    let note = (await contacts.getContact(dev.db, id))!;
    expect(note.state).toBe('attention');
    expect(note.errors).toEqual([{ field: 'notes', code: 'REQUIRED', message: 'Write the notes.' }]);
    const [failed] = await outbox.listForRecord(dev.db, id);
    expect(failed!.state).toBe('attention');
    expect((failed!.lastError as { correlationId?: string } | null)?.correlationId).toBeTruthy();

    // The worker edits and submits again: a new command supersedes the refused one.
    await visits.saveDraft(dev.ctx, id, { ...note.draft!, notes: textToRichNote('Corrected notes.') });
    expect((await visits.submitVisit(dev.ctx, id)).ok).toBe(true);
    await dev.engine.syncNow('submit');
    note = (await contacts.getContact(dev.db, id))!;
    expect(note.state).toBe('synced');
    const items = await outbox.listForRecord(dev.db, id);
    expect(items.map((i) => i.state)).toEqual(['superseded', 'applied']);
  });

  it('treats a lost response as sent once CCWIS answers duplicate (Spec tech §6.4)', async () => {
    const c = cpsCase(server, 'Brandt');
    const id = await capture(dev, 'cps', c.id, homeVisit(dev, c.people.map((p) => p.personId)));
    await visits.submitVisit(dev.ctx, id);
    await sw(server, '/switches', { loseResponses: 1 });
    await dev.engine.syncNow('submit');
    expect((await contacts.getContact(dev.db, id))!.state).toBe('queued');
    expect(server.state.contacts.filter((x) => x.id === id)).toHaveLength(1);

    await dev.engine.syncNow('retry');
    expect((await contacts.getContact(dev.db, id))!.state).toBe('synced');
    expect(server.state.contacts.filter((x) => x.id === id)).toHaveLength(1);
    const [item] = await outbox.listForRecord(dev.db, id);
    expect(item!.result).toMatchObject({ result: 'duplicate' });
  });

  it('refuses a future start time with the CCWIS CPS message', async () => {
    const c = cpsCase(server, 'Calder');
    const draft = homeVisit(dev, c.people.map((p) => p.personId));
    const id = await capture(dev, 'cps', c.id, { ...draft, occurredAt: new Date(dev.clock.now() + 30 * MIN).toISOString(), endedAt: null });
    const r = await visits.submitVisit(dev.ctx, id);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors).toContainEqual({ field: 'occurredAt', code: 'IN_FUTURE', message: 'The contact cannot be in the future.' });
    expect(await outbox.listForRecord(dev.db, id)).toHaveLength(0);
  });

  it('corrects device clock skew before stamping a visit (Spec tech §12.3)', async () => {
    const skewed = await createDevice(server, { deviceSkewMs: 10 * MIN });
    await skewed.engine.syncNow('sign-in');
    expect(Math.abs(skewed.clock.offsetMs() + 10 * MIN)).toBeLessThan(2000);
    expect(skewed.engine.getStatus().clockWarning).toBe(true);
    const c = cpsCase(server, 'Calder');
    const stamped = visits.stamp(skewed.ctx);
    expect(Math.abs(Date.parse(stamped) - Date.now())).toBeLessThan(2 * MIN);
    const id = await capture(skewed, 'service', server.state.cases.find((x) => x.caseLabel === 'Haddad family')!.id, {
      ...homeVisit(skewed, server.state.cases.find((x) => x.caseLabel === 'Haddad family')!.people.map((p) => p.personId)),
      purposes: ['caseworker-visit'],
      occurredAt: stamped,
      endedAt: stamped,
      direction: 'initiated',
    });
    expect((await visits.submitVisit(skewed.ctx, id)).ok).toBe(true);
    await skewed.engine.syncNow('submit');
    expect((await contacts.getContact(skewed.db, id))!.state).toBe('synced');
    void c;
    skewed.engine.stop();
  });

  it('settles a version conflict field by field (MOB-SYNC-05)', async () => {
    const c = cpsCase(server, 'Calder');
    const id = await capture(dev, 'cps', c.id, homeVisit(dev, c.people.map((p) => p.personId)));
    await visits.submitVisit(dev.ctx, id);
    await dev.engine.syncNow('submit');
    expect((await contacts.getContact(dev.db, id))!.state).toBe('synced');

    // The worker corrects the travel time and the notes on the device ...
    await visits.beginCorrection(dev.ctx, id);
    const draft = (await contacts.getContact(dev.db, id))!.draft!;
    await visits.saveDraft(dev.ctx, id, { ...draft, travelMinutes: 35, notes: textToRichNote('Device notes.') });
    // ... while someone changes the notes and location in CCWIS.
    await sw(server, `/contacts/${id}/edit`, { narrative: 'Server notes.', notes: textToRichNote('Server notes.'), locationCode: 'relative-home' });
    await visits.submitVisit(dev.ctx, id);
    await dev.engine.syncNow('submit');
    let note = (await contacts.getContact(dev.db, id))!;
    expect(note.state).toBe('attention');
    const failed = (await outbox.listForRecord(dev.db, id)).find((i) => i.state === 'attention')!;
    expect(failed.reason).toBe('conflict');
    expect(note.server!.version).toBe(1);

    const k = (await visits.prepareConflict(dev.ctx, id))!;
    // Notes changed on both sides: the worker chooses. Travel time (device only) and the location
    // (CCWIS only) merge without asking.
    expect(k.fields.map((f) => f.field)).toEqual(['notes']);
    await visits.resolveConflict(dev.ctx, k.id, { notes: 'device' });
    await dev.engine.syncNow('submit');
    note = (await contacts.getContact(dev.db, id))!;
    expect(note.state).toBe('synced');
    const row = server.state.contacts.find((x) => x.id === id)!;
    expect(row.travelMinutes).toBe(35);
    expect(row.locationCode).toBe('relative-home');
    expect(row.narrative).toBe('Device notes.');
    expect((await conflictRepo.getConflict(dev.db, k.id))!.state).toBe('resolved');
  });

  it('pauses a case whose access was lost and keeps the work (Spec tech §7, MOB-BRF-05)', async () => {
    const c = cpsCase(server, 'Brandt');
    const id = await capture(dev, 'cps', c.id, homeVisit(dev, c.people.map((p) => p.personId)));
    await visits.submitVisit(dev.ctx, id);
    await sw(server, `/cases/cps/${c.id}/reassign`, { to: 'worker2' });
    await dev.engine.syncNow('submit');
    const [item] = await outbox.listForRecord(dev.db, id);
    expect(item!.state).toBe('attention');
    expect(item!.reason).toBe('access-lost');
    // The case left the briefcase, but stays on the device until its unsent work is resolved.
    const held = await brief.getCase(dev.db, 'cps', c.id);
    expect(held?.removalPending).toBe('reassigned');
    expect(server.state.audit.some((a) => a.action === 'mobile.exception-queued')).toBe(true);
  });

  it('refreshes an expired access token once, then asks for sign-in (MOB-AUTH)', async () => {
    await sw(server, '/tokens/expire');
    await dev.engine.syncNow('manual');
    expect(dev.engine.getStatus().blocked).toBeNull();
    expect(dev.events.authRequired).toBe(0);

    await sw(server, '/tokens/expire', { refresh: true });
    await dev.engine.syncNow('manual');
    expect(dev.engine.getStatus().blocked).toBe('auth-required');
    expect(dev.events.authRequired).toBeGreaterThan(0);
  });

  it('stops sending below the minimum app version and keeps the queue (Spec tech §12.1)', async () => {
    const c = cpsCase(server, 'Calder');
    const id = await capture(dev, 'cps', c.id, homeVisit(dev, c.people.map((p) => p.personId)));
    await visits.submitVisit(dev.ctx, id);
    await sw(server, '/minimum-version', { version: '2.0.0' });
    await dev.engine.syncNow('sign-in');
    expect(dev.engine.getStatus().blocked).toBe('update-required');
    expect((await contacts.getContact(dev.db, id))!.state).toBe('queued');
  });

  it('crypto-erases on the wipe flag (Spec tech §12.1)', async () => {
    await dev.api.registerDevice({ deviceId: dev.deviceId, platform: 'android', osVersion: '15', appVersion: '1.0.0', model: null, mdmId: null, pushToken: null });
    await sw(server, `/devices/${dev.deviceId}/status`, { status: 'wipe' });
    await dev.engine.syncNow('sign-in');
    expect(dev.events.wiped).toBe(1);
  });

  it('adds an addendum after the edit window (MOB-VIS-07)', async () => {
    const svc = server.state.cases.find((x) => x.caseLabel === 'Okafor family')!;
    const old = server.state.contacts.find((x) => x.caseId === svc.id && x.pinned)!;
    const r = await visits.addAddendum(dev.ctx, old.id, 'Addendum: the placement address changed.');
    expect(r.ok).toBe(true);
    await dev.engine.syncNow('submit');
    const addenda = server.state.contacts.filter((x) => x.addendumOf === old.id);
    expect(addenda).toHaveLength(1);
    const note = (await contacts.getContact(dev.db, old.id))!;
    expect(note.server!.addenda.map((a) => a.narrative)).toEqual(['Addendum: the placement address changed.']);
  });
});

describe('feature hooks', () => {
  it('calls onNoteSubmitted inside the submit transaction with the carrying command', async () => {
    const server = new StandInServer();
    const dev = await createDevice(server);
    await dev.engine.syncNow('sign-in');
    const seen: { commandId: string; type: string; inTx: boolean }[] = [];
    dev.ctx.hooks = {
      onNoteSubmitted: [
        async (tx, _ctx, e) => {
          const row = await tx.get<{ n: number }>('SELECT COUNT(*) AS n FROM outbox WHERE command_id = ?', [e.commandId]);
          seen.push({ commandId: e.commandId, type: e.type, inTx: (row?.n ?? 0) === 1 });
        },
      ],
    };
    const c = cpsCase(server, 'Calder');
    const id = await capture(dev, 'cps', c.id, homeVisit(dev, c.people.map((p) => p.personId)));
    const r = await visits.submitVisit(dev.ctx, id);
    expect(r.ok && seen).toEqual([{ commandId: r.ok ? r.commandId : '', type: 'contact.record', inTx: true }]);
    dev.engine.stop();
  });
});
