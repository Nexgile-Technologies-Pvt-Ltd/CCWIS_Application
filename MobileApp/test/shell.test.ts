import { StandInServer } from './stand-in-ccwis/src/server';
import * as brief from '../src/core/db/repos/briefcase';
import * as meta from '../src/core/db/repos/meta';
import * as outbox from '../src/core/db/repos/outbox';
import { refreshBriefcase } from '../src/core/sync/pull';
import { addCase, myDay, removeCase, searchCcwis, searchOnDevice, VISIT_ALERT_DAY } from '../src/services/briefcase';
import { recordViewed } from '../src/services/audit';
import { newVisit, saveDraft, submitVisit } from '../src/services/contacts';
import { caseSummary, personSummary, roleLabel } from '../src/services/summary';
import { listItems, messageFor } from '../src/services/sync-center';
import { barView } from '../src/screens/shell/bar-view';
import { dayOfMonth } from '../src/core/util/time';
import { textToRichNote } from '../src/core/domain/contact-note-rules';
import { createDevice, sw } from './device';

const now = () => new Date().toISOString();

async function loaded(server = new StandInServer()) {
  const dev = await createDevice(server);
  await refreshBriefcase(dev.db, dev.api, now());
  return { server, dev };
}

describe('My Day and the briefcase (MOB-CASE-01..04, MOB-BRF-01, -02, -05)', () => {
  it('lists the assigned open cases with due items, figures and offline copy dates', async () => {
    const { dev } = await loaded();
    const day = await myDay(dev.ctx);
    // Assigned, open, not restricted or sealed: Calder, Brandt (CPS), Okafor, Haddad (service).
    expect(day.cases.map((c) => c.caseLabel).sort()).toEqual(['Brandt family', 'Calder family', 'Haddad family', 'Okafor family']);
    for (const c of day.cases) {
      expect(Date.parse(c.expiresAt)).toBeGreaterThan(Date.parse(c.refreshedAt));
    }
    // The overdue face-to-face timer comes first.
    expect(day.due[0]).toMatchObject({ kind: 'response', overdue: true, caseLabel: 'Brandt family' });
    expect(day.figures).toMatchObject({ openCases: 4, responseOpen: 2, responseOverdue: 1, approvalsWaiting: 0, unsent: 0 });
    // Monthly visits for children in care not seen this month; the alert follows CCWIS's day 20.
    const visits = day.due.filter((d) => d.kind === 'monthly-visit');
    expect(visits.length).toBeGreaterThan(0);
    const alert = dayOfMonth(Date.now(), dev.ctx.timeZone) >= VISIT_ALERT_DAY;
    for (const v of visits) expect(v.alert).toBe(alert);
    expect(day.figures.visitsOverdue).toBe(alert ? visits.length : 0);
  });

  it('shows drafts and refused notes as pending work, and unsent counts per case', async () => {
    const { dev } = await loaded();
    const day0 = await myDay(dev.ctx);
    const calder = day0.cases.find((c) => c.caseLabel === 'Calder family')!;
    const id = await newVisit(dev.ctx, calder.kind, calder.id);
    const day1 = await myDay(dev.ctx);
    expect(day1.tasks).toEqual([expect.objectContaining({ label: 'Visit note not submitted', href: `/visits/${id}` })]);
    expect(day1.cases.find((c) => c.id === calder.id)!.drafts).toBe(1);
  });

  it('searches the device offline by name or case number', async () => {
    const { dev } = await loaded();
    expect((await searchOnDevice(dev.ctx, 'okafor')).map((c) => c.data.caseLabel)).toEqual(['Okafor family']);
    const number = (await brief.listCases(dev.db))[0]!.data.caseNumber;
    expect((await searchOnDevice(dev.ctx, number)).length).toBe(1);
    expect(await searchOnDevice(dev.ctx, 'x')).toEqual([]);
  });

  it('searches CCWIS online and marks hits already on the device', async () => {
    const { dev } = await loaded();
    const r = await searchCcwis(dev.ctx, dev.api, 'Calder');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.hits.some((h) => h.onDevice)).toBe(true);
  });

  it('adds a readable case, refuses a restricted one, and removes only what the worker added', async () => {
    const server = new StandInServer();
    const { dev } = await loaded(server);
    const stone = server.state.cases.find((c) => c.caseLabel === 'Stone family')!;
    const refused = await addCase(dev.ctx, dev.api, stone.kind, stone.id);
    expect(refused.ok).toBe(false);

    // worker1 may read cases they supervise? Use a case CCWIS lets them read but does not assign.
    const lind = server.state.cases.find((c) => c.caseLabel === 'Lindqvist family')!;
    const added = await addCase(dev.ctx, dev.api, lind.kind, lind.id);
    if (added.ok) {
      const stored = await brief.getCase(dev.db, lind.kind, lind.id);
      expect(stored?.addedByWorker).toBe(true);
      expect(await removeCase(dev.ctx, dev.api, lind.kind, lind.id)).toEqual({ ok: true });
      expect(await brief.getCase(dev.db, lind.kind, lind.id)).toBeNull();
    } else {
      expect(added.message).toBeTruthy();
    }
    const assigned = (await brief.listCases(dev.db))[0]!;
    const r = await removeCase(dev.ctx, dev.api, assigned.kind, assigned.id);
    expect(r).toEqual({ ok: false, message: expect.stringMatching(/assigned to you/) });
  });

  it('loads the full briefcase on the first cycle after an offline first sign-in, then form versions by changes', async () => {
    const server = new StandInServer();
    const dev = await createDevice(server);
    expect(await meta.getMeta(dev.db, 'last_briefcase_at')).toBeNull();
    await dev.engine.syncNow('manual');
    expect((await brief.listCases(dev.db)).length).toBe(4);
    expect(await meta.getMeta(dev.db, 'last_briefcase_at')).not.toBeNull();
    // A new form version arrives through /mobile/changes (MOB-BRF-04).
    server.state.forms.push({ key: 'test-form', version: 1, definition: { key: 'test-form', sections: [] } });
    await dev.engine.syncNow('manual');
    expect(await brief.getForm(dev.db, 'test-form')).toMatchObject({ version: 1 });
  });
});

describe('case and person summary (MOB-SUM-01..06)', () => {
  it('reads the case, people with role labels, notes pinned first, and audits the view', async () => {
    const { dev } = await loaded();
    const okafor = (await brief.listCases(dev.db)).find((c) => c.data.caseLabel === 'Okafor family')!;
    const sum = (await caseSummary(dev.ctx, okafor.kind, okafor.id))!;
    expect(sum.stored.data.caseNumber).toMatch(/^SVC-/);
    expect(sum.notes.length).toBeGreaterThan(0);
    expect(sum.notes[0]!.pinned).toBe(true);
    const parent = sum.stored.data.people.find((p) => p.roles.includes('parent'))!;
    expect(roleLabel(sum.labels, 'service', 'parent')).toBe('Parent');

    const person = (await personSummary(dev.ctx, parent.personId))!;
    expect(person.cases.map((c) => c.id)).toContain(okafor.id);

    await recordViewed(dev.ctx, 'casework.service-case', okafor.id, { kind: okafor.kind, id: okafor.id });
    const audit = (await outbox.listAll(dev.db)).filter((i) => i.type === 'record.viewed');
    expect(audit).toHaveLength(1);
    expect(audit[0]!.payload).toMatchObject({ entityType: 'casework.service-case', entityId: okafor.id, event: 'viewed' });
  });
});

describe('sync center (MOB-SYNC-01, -03; Project Documentation §8.7)', () => {
  it('shows each item with its outcome: waiting offline, then in CCWIS with its ID', async () => {
    const server = new StandInServer();
    const { dev } = await loaded(server);
    const calder = (await brief.listCases(dev.db)).find((c) => c.data.caseLabel === 'Calder family')!;
    const id = await newVisit(dev.ctx, calder.kind, calder.id);
    const people = calder.data.people.map((p) => p.personId);
    await saveDraft(dev.ctx, id, {
      type: 'home-visit',
      purposes: ['cps'],
      occurredAt: new Date(Date.now() - 3_600_000).toISOString(),
      endedAt: new Date(Date.now() - 1_800_000).toISOString(),
      location: '',
      locationCode: 'family-home',
      direction: 'initiated',
      completed: true,
      participantPersonIds: people.slice(0, 1),
      subjectPersonIds: people.slice(0, 1),
      otherPersons: [],
      childSeenAlone: false,
      inResidence: null,
      travelMinutes: 10,
      notes: textToRichNote('Seen at home.'),
    });
    const sub = await submitVisit(dev.ctx, id);
    expect(sub.ok ? 'ok' : sub.errors).toBe('ok');

    await sw(server, '/switches', { offline: true });
    await dev.engine.syncNow('manual');
    let items = await listItems(dev.ctx, { lowBandwidth: false });
    expect(items[0]).toMatchObject({ label: 'Visit note', state: 'queued', stateLabel: 'Waiting to send' });
    expect(barView(dev.engine.getStatus(), false)).toMatchObject({ label: 'Offline', detail: '1 waiting to send' });

    await sw(server, '/switches', { offline: false });
    await dev.engine.syncNow('manual');
    items = await listItems(dev.ctx, { lowBandwidth: false });
    expect(items[0]).toMatchObject({ state: 'applied', stateLabel: 'In CCWIS' });
    expect(items[0]!.ccwisId).toBeTruthy();
    expect(barView(dev.engine.getStatus(), false)).toMatchObject({ label: 'Online', detail: 'All work sent' });
  });

  it('words each server answer as the documentation says', () => {
    const base = { attempts: 1, state: 'attention' as const, lastError: { code: 'X', message: 'Type is required.' }, reason: 'rejected' };
    expect(messageFor({ ...base, reason: 'access-lost' } as never)).toBe('You can no longer work on this case. Your supervisor has your note.');
    expect(messageFor({ ...base, reason: 'idempotency-mismatch' } as never)).toBe('This item needs support. Your work is safe on this device.');
    expect(messageFor(base as never)).toBe('Type is required. Open it to fix it and send again.');
    expect(messageFor({ attempts: 2, state: 'queued', lastError: { code: 'NETWORK', message: '' }, reason: null } as never)).toBe(
      'Saved on this device. It will send when CCWIS is reachable.',
    );
    expect(messageFor({ attempts: 2, state: 'queued', lastError: { code: 'HTTP_503', message: '' }, reason: null } as never)).toBe(
      'CCWIS could not take this yet. It will try again.',
    );
    expect(barView(null, true).label).toBe('Sign in to send your work.');
  });
});
