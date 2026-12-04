import { StandInServer } from '../../../test/stand-in-ccwis/src/server';
import type { StandInSafetyCheck, StandInEmergency, StandInTrackPoint } from '../../../test/stand-in-ccwis/src/features/safety';
import * as outbox from '@/core/db/repos/outbox';
import { selectBatch } from '@/core/sync/batch';
import { createDevice, sw, type TestDevice } from '../../../test/device';
import {
  checkIn,
  checkOut,
  checkSendState,
  checkStatus,
  reminderTime,
  resumeSafety,
  validateExpectedMinutes,
  CHECK_MESSAGES,
} from './checkins';
import { dialString, emergencyContacts, emergencySent, startEmergency } from './emergency';
import { flushLocation, LocationSink, recordPoints } from './location';
import { directionsUrl, openDirections } from './navigation';
import type { EmergencyLocator, Launcher, LocationTracker, Position, VisitReminders } from './ports';
import * as repo from './repo';
import { SAFETY_PLACEHOLDERS } from './settings';

const MIN = 60_000;

function fakeReminders() {
  const scheduled = new Map<string, { at: number; checkId: string }>();
  let n = 0;
  const r: VisitReminders & { scheduled: typeof scheduled } = {
    scheduled,
    async schedule(at, checkId) {
      const id = `r${++n}`;
      scheduled.set(id, { at, checkId });
      return id;
    },
    async cancel(id) {
      scheduled.delete(id);
    },
  };
  return r;
}

function fakeTracker(allow = true) {
  const t: LocationTracker & { running: string | null; starts: number } = {
    running: null,
    starts: 0,
    async start(id) {
      t.starts += 1;
      if (!allow) return false;
      t.running = id;
      return true;
    },
    async stop() {
      t.running = null;
    },
    async isRunning() {
      return t.running !== null;
    },
  };
  return t;
}

const at = (dev: TestDevice, offsetMin = 0, lat = 39.7817, lon = -89.6501): Position => ({
  time: dev.clock.now() + offsetMin * MIN,
  latitude: lat,
  longitude: lon,
  accuracy: 12.34,
});

function cpsCase(server: StandInServer) {
  const c = server.state.cases.find((x) => x.kind === 'cps' && x.visitAddress && x.workerId === server.user('worker1').id);
  if (!c) throw new Error('no CPS case with an address');
  return c;
}

const checksOn = (s: StandInServer) => (s.state.records['safety-check'] ?? {}) as Record<string, StandInSafetyCheck>;
const tracksOn = (s: StandInServer) => (s.state.records['safety-location'] ?? {}) as Record<string, StandInTrackPoint[]>;
const emergenciesOn = (s: StandInServer) => (s.state.records['safety-emergency'] ?? {}) as Record<string, StandInEmergency>;
const supervisorNotes = (s: StandInServer, type: string) =>
  s.state.notifications.filter((n) => n.userId === s.user('supervisor1').id && n.type === type);

describe('safety rules (MOB-SAFE-01)', () => {
  it('MOB-SAFE-01 accepts whole minutes from 1 to the placeholder maximum', () => {
    expect(validateExpectedMinutes(45)).toBeNull();
    expect(validateExpectedMinutes(SAFETY_PLACEHOLDERS.maxExpectedMinutes)).toBeNull();
    for (const bad of [0, -5, 1.5, NaN, SAFETY_PLACEHOLDERS.maxExpectedMinutes + 1])
      expect(validateExpectedMinutes(bad)).toEqual({ field: 'expectedMinutes', code: 'INVALID', message: CHECK_MESSAGES.minutes });
  });

  it('MOB-SAFE-01 reminds near the end, or at the end of a visit shorter than the lead time', () => {
    const start = Date.parse('2026-12-03T15:00:00Z');
    expect(reminderTime(start, start + 60 * MIN, 10)).toBe(start + 50 * MIN);
    expect(reminderTime(start, start + 5 * MIN, 10)).toBe(start + 5 * MIN);
  });

  it('MOB-SAFE-01 shows in progress, due soon, overdue and checked out', () => {
    const end = '2026-12-03T10:00:00-06:00';
    const endMs = Date.parse(end);
    expect(checkStatus({ state: 'open', expectedEndAt: end }, endMs - 30 * MIN)).toEqual({ phase: 'in-progress', minutesLeft: 30 });
    expect(checkStatus({ state: 'open', expectedEndAt: end }, endMs - 5 * MIN)).toEqual({ phase: 'due-soon', minutesLeft: 5 });
    expect(checkStatus({ state: 'open', expectedEndAt: end }, endMs + 3 * MIN)).toEqual({ phase: 'overdue', minutesLeft: -3 });
    expect(checkStatus({ state: 'closed', expectedEndAt: end }, endMs)).toEqual({ phase: 'checked-out', minutesLeft: null });
  });
});

describe('navigation hand-off (MOB-GEO-01)', () => {
  it('MOB-GEO-01 builds Apple Maps directions on iOS and a geo: address query on Android, address only', () => {
    const a = '418 Juniper Lane, Springfield, IL 62704';
    expect(directionsUrl(a, 'ios')).toBe('https://maps.apple.com/directions?destination=418%20Juniper%20Lane%2C%20Springfield%2C%20IL%2062704&mode=driving');
    expect(directionsUrl(a, 'android')).toBe('geo:0,0?q=418%20Juniper%20Lane%2C%20Springfield%2C%20IL%2062704');
    expect(directionsUrl('  1st  & Pike ', 'android')).toBe('geo:0,0?q=1st%20%26%20Pike');
  });
});

describe('emergency numbers (MOB-SAFE-02)', () => {
  it('MOB-SAFE-02 dials digits, keeps a leading + and adds an extension after a pause', () => {
    expect(dialString('(555) 010-0150')).toBe('5550100150');
    expect(dialString('+1 555 010 0150', 'x 23')).toBe('+15550100150,23');
    expect(dialString('n/a')).toBeNull();
  });
});

describe('safety against the stand-in CCWIS', () => {
  let server: StandInServer;
  let dev: TestDevice;

  beforeEach(async () => {
    server = new StandInServer();
    dev = await createDevice(server);
    await dev.engine.syncNow('sign-in');
  });

  afterEach(() => dev.engine.stop());

  it('MOB-SAFE-01 checks in offline, reminds near the end and sends the check-in first at the next connection', async () => {
    const c = cpsCase(server);
    const reminders = fakeReminders();
    await sw(server, '/switches', { offline: true });
    const r = await checkIn(dev.ctx, { caseKind: 'cps', caseId: c.id, expectedMinutes: 60, shareLocation: false }, { reminders });
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    const check = (await repo.getCheck(dev.db, r.checkId))!;
    expect(check.state).toBe('open');
    expect(Date.parse(check.expectedEndAt) - Date.parse(check.checkedInAt)).toBe(60 * MIN);
    // The reminder is on the device, 10 minutes (placeholder) before the end; it carries ids only.
    const offset = dev.clock.offsetMs();
    expect([...reminders.scheduled.values()]).toEqual([{ at: Date.parse(check.expectedEndAt) - 10 * MIN - offset, checkId: r.checkId }]);
    expect(check.reminderId).toBe('r1');

    const [item] = await outbox.listForRecord(dev.db, r.checkId);
    expect(item).toMatchObject({ type: 'safety.check-in', priority: outbox.PRIORITY.safety, caseKind: null, caseId: null });
    expect(item!.payload).toEqual({ caseKind: 'cps', caseId: c.id, checkedInAt: check.checkedInAt, expectedEndAt: check.expectedEndAt, locationConsent: false });

    await dev.engine.syncNow('submit');
    expect(await checkSendState(dev.db, r.checkId)).toEqual({ checkIn: 'waiting', checkOut: null });
    await sw(server, '/switches', { offline: false });
    await dev.engine.syncNow('network');
    expect(await checkSendState(dev.db, r.checkId)).toEqual({ checkIn: 'sent', checkOut: null });
    expect(checksOn(server)[r.checkId]).toMatchObject({ caseId: c.id, supervisorId: c.supervisorId, checkedOutAt: null });

    const out = await checkOut(dev.ctx, r.checkId, { reminders });
    expect(out.ok).toBe(true);
    expect(reminders.scheduled.size).toBe(0);
    await dev.engine.syncNow('submit');
    expect(await checkSendState(dev.db, r.checkId)).toEqual({ checkIn: 'sent', checkOut: 'sent' });
    expect(checksOn(server)[r.checkId]!.checkedOutAt).toBe((await repo.getCheck(dev.db, r.checkId))!.checkedOutAt);
    // Checked out in time: no overdue alert.
    expect(supervisorNotes(server, 'safety-overdue')).toHaveLength(0);
  });

  it('MOB-SAFE-01 schedules the reminder by the device clock when it is wrong (tech §12.3: clock 10 minutes fast)', async () => {
    const fast = await createDevice(server, { deviceSkewMs: 10 * MIN });
    await fast.engine.syncNow('sign-in');
    const reminders = fakeReminders();
    const r = await checkIn(fast.ctx, { caseKind: 'cps', caseId: cpsCase(server).id, expectedMinutes: 30, shareLocation: false }, { reminders });
    if (!r.ok) throw new Error('check-in');
    const check = (await repo.getCheck(fast.db, r.checkId))!;
    const [rem] = [...reminders.scheduled.values()];
    // 20 minutes after check-in by CCWIS time, which the fast device clock reads 10 minutes later.
    expect(Math.abs(rem!.at - (Date.parse(check.checkedInAt) + 20 * MIN + 10 * MIN))).toBeLessThan(2_000);
    fast.engine.stop();
  });

  it('MOB-SAFE-01 allows one visit at a time, only for a case on the device', async () => {
    const c = cpsCase(server);
    expect(await checkIn(dev.ctx, { caseKind: 'cps', caseId: '0193aaaa-0000-7000-8000-000000000000', expectedMinutes: 30, shareLocation: false })).toEqual({
      ok: false,
      errors: [{ field: 'caseId', code: 'NOT_ON_DEVICE', message: CHECK_MESSAGES.caseNotOnDevice }],
    });
    expect((await checkIn(dev.ctx, { caseKind: 'cps', caseId: c.id, expectedMinutes: 30, shareLocation: false })).ok).toBe(true);
    expect(await checkIn(dev.ctx, { caseKind: 'cps', caseId: c.id, expectedMinutes: 30, shareLocation: false })).toEqual({
      ok: false,
      errors: [{ code: 'ALREADY_CHECKED_IN', message: CHECK_MESSAGES.alreadyCheckedIn }],
    });
    expect(await checkOut(dev.ctx, 'nope')).toEqual({ ok: false, errors: [{ code: 'NOT_CHECKED_IN', message: CHECK_MESSAGES.notCheckedIn }] });
  });

  it('MOB-SAFE-01 alerts the supervisor once when the check-out is overdue, as soon as the check-in reaches CCWIS', async () => {
    const c = cpsCase(server);
    await sw(server, '/switches', { offline: true });
    const r = await checkIn(dev.ctx, { caseKind: 'cps', caseId: c.id, expectedMinutes: 15, shareLocation: false });
    if (!r.ok) throw new Error('check-in');
    // The worker stays offline past the expected end.
    await sw(server, '/switches', { offline: false, clockOffsetMs: 40 * MIN });
    await dev.engine.syncNow('network');
    const alerts = supervisorNotes(server, 'safety-overdue');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ priority: 'urgent', subject: 'Overdue visit check-out', recordId: c.id, recordLabel: c.caseNumber });
    expect(alerts[0]!.body).toBe(`Jordan Ellis has not checked out of a visit due to end at ${alerts[0]!.body.match(/at (.*)\.$/)![1]}.`);
    // The device shows the visit as overdue by corrected time.
    expect(checkStatus((await repo.getCheck(dev.db, r.checkId))!, dev.clock.now()).phase).toBe('overdue');

    await dev.engine.syncNow('interval');
    expect(supervisorNotes(server, 'safety-overdue')).toHaveLength(1);

    // The supervisor's own device lists the alert after its sync (MOB-NOTE-01).
    const sup = await createDevice(server, { username: 'supervisor1' });
    await sup.engine.syncNow('sign-in');
    const n = await sup.db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM notification WHERE payload LIKE '%safety-overdue%'`);
    expect(n?.n).toBe(1);
    sup.engine.stop();
  });

  it('MOB-SAFE-01 alerts the supervisor while the worker is out of reach, once CCWIS has the check-in', async () => {
    const c = cpsCase(server);
    const r = await checkIn(dev.ctx, { caseKind: 'cps', caseId: c.id, expectedMinutes: 30, shareLocation: false });
    if (!r.ok) throw new Error('check-in');
    await dev.engine.syncNow('submit');
    expect(supervisorNotes(server, 'safety-overdue')).toHaveLength(0);
    // The worker's phone is silent; any later CCWIS request (another user's) runs the timed check.
    await sw(server, '/switches', { clockOffsetMs: 31 * MIN });
    const sup = await createDevice(server, { username: 'supervisor1' });
    await sup.engine.syncNow('sign-in');
    expect(supervisorNotes(server, 'safety-overdue')).toHaveLength(1);
    sup.engine.stop();
  });

  it('MOB-SAFE-01 sends safety events ahead of other work and never behind a paused case (tech §6.5)', async () => {
    const c = cpsCase(server);
    // A case whose queue is paused because access was lost (Spec, tech §7).
    const paused = {
      ...(await outbox.listAll(dev.db))[0],
      seq: 1,
      commandId: 'x1',
      type: 'contact.record' as const,
      caseKind: 'cps' as const,
      caseId: c.id,
      state: 'attention' as const,
      reason: 'access-lost',
      dependsOn: [],
      nextAttemptAt: null,
      media: false,
      sendNow: false,
      priority: outbox.PRIORITY.record,
      sizeBytes: 10,
    } as outbox.OutboxItem;
    const r = await checkIn(dev.ctx, { caseKind: 'cps', caseId: c.id, expectedMinutes: 30, shareLocation: false });
    if (!r.ok) throw new Error('check-in');
    const open = await outbox.listByState(dev.db, ['queued']);
    const batch = selectBatch([paused, ...open], new Set(), { now: dev.clock.now(), maxCommands: 25, maxBytes: 1 << 20, lowBandwidth: false });
    expect(batch.map((b) => b.type)).toEqual(['safety.check-in']);
  });

  it('MOB-SAFE-03 keeps location only during a consented visit, queues it and deletes it once CCWIS holds it', async () => {
    const c = cpsCase(server);
    const tracker = fakeTracker();
    // No visit: nothing is stored (MOB-SEC-11).
    expect(await new LocationSink(() => dev.ctx).deliver([at(dev)])).toBe(0);

    const noConsent = await checkIn(dev.ctx, { caseKind: 'cps', caseId: c.id, expectedMinutes: 60, shareLocation: false }, { tracker });
    if (!noConsent.ok) throw new Error('check-in');
    expect(noConsent.trackingStarted).toBe(false);
    expect(tracker.starts).toBe(0);
    expect(await recordPoints(dev.ctx, noConsent.checkId, [at(dev)])).toBe(0);
    await checkOut(dev.ctx, noConsent.checkId, { tracker });

    const r = await checkIn(dev.ctx, { caseKind: 'cps', caseId: c.id, expectedMinutes: 60, shareLocation: true }, { tracker });
    if (!r.ok) throw new Error('check-in');
    expect(r.trackingStarted).toBe(true);
    expect(tracker.running).toBe(r.checkId);
    // The first point goes at once; points before the check-in or bad coordinates are dropped.
    expect(await recordPoints(dev.ctx, r.checkId, [at(dev), at(dev, -30), { ...at(dev), latitude: 123 }])).toBe(1);
    let track = (await outbox.listForRecord(dev.db, r.checkId)).filter((i) => i.type === 'location.track');
    expect(track).toHaveLength(1);
    expect(track[0]!.dependsOn).toEqual([(await outbox.listForRecord(dev.db, r.checkId))[0]!.commandId]);
    expect(track[0]!.payload).toMatchObject({ reason: 'tracking', activityId: r.checkId, points: [{ latitude: 39.7817, longitude: -89.6501, accuracy: 12.3 }] });

    // Later points wait for the queue interval, then go together; check-out sends what is left.
    await recordPoints(dev.ctx, r.checkId, [at(dev, 0.5, 39.79), at(dev, 1, 39.8)]);
    expect((await outbox.listForRecord(dev.db, r.checkId)).filter((i) => i.type === 'location.track')).toHaveLength(1);
    expect((await repo.unsentPoints(dev.db, r.checkId)).length).toBe(2);
    await dev.engine.syncNow('submit');
    expect(tracksOn(server)[r.checkId]).toHaveLength(1);
    // CCWIS holds the first point: the device no longer keeps it.
    expect((await repo.pointsOf(dev.db, r.checkId)).map((p) => p.latitude)).toEqual([39.79, 39.8]);

    await checkOut(dev.ctx, r.checkId, { tracker });
    expect(tracker.running).toBeNull();
    await dev.engine.syncNow('submit');
    expect(tracksOn(server)[r.checkId]!.map((p) => p.latitude)).toEqual([39.7817, 39.79, 39.8]);
    expect(await repo.pointsOf(dev.db, r.checkId)).toEqual([]);
    // After check-out nothing more is kept.
    expect(await recordPoints(dev.ctx, r.checkId, [at(dev, 2)])).toBe(0);
  });

  it('MOB-SAFE-03 queues points at the placeholder interval and when the store reopens after a lock', async () => {
    const c = cpsCase(server);
    const r = await checkIn(dev.ctx, { caseKind: 'cps', caseId: c.id, expectedMinutes: 120, shareLocation: true });
    if (!r.ok) throw new Error('check-in');
    await recordPoints(dev.ctx, r.checkId, [at(dev)]);
    await recordPoints(dev.ctx, r.checkId, [at(dev, 0.2)]);
    expect((await repo.unsentPoints(dev.db, r.checkId)).length).toBe(1);
    // Past the interval, by corrected time.
    dev.clock.setOffsetMs(dev.clock.offsetMs() + SAFETY_PLACEHOLDERS.locationQueueMinutes * MIN);
    await recordPoints(dev.ctx, r.checkId, [at(dev)]);
    expect((await repo.unsentPoints(dev.db, r.checkId)).length).toBe(0);
    expect((await outbox.listForRecord(dev.db, r.checkId)).filter((i) => i.type === 'location.track')).toHaveLength(2);

    // Store closed (offline window ended, or the OS restarted the app): points wait in memory.
    let open = false;
    const sink = new LocationSink(() => (open ? dev.ctx : null));
    expect(await sink.deliver([at(dev), at(dev, 0.1)])).toBe(0);
    expect(sink.buffered()).toBe(2);
    open = true;
    expect(await sink.flush()).toBe(2);
    expect(sink.buffered()).toBe(0);
    expect((await flushLocation(dev.ctx)).length).toBe(1);
    expect(await repo.unsentPoints(dev.db, r.checkId)).toEqual([]);
  });

  it('MOB-SAFE-03 restarts tracking after an app restart only for a consented visit in progress', async () => {
    const c = cpsCase(server);
    const tracker = fakeTracker();
    expect(await resumeSafety(dev.ctx, { tracker })).toEqual({ checkId: null, tracking: false });
    const r = await checkIn(dev.ctx, { caseKind: 'cps', caseId: c.id, expectedMinutes: 60, shareLocation: true });
    if (!r.ok) throw new Error('check-in');
    expect(await resumeSafety(dev.ctx, { tracker })).toEqual({ checkId: r.checkId, tracking: true });
    await checkOut(dev.ctx, r.checkId);
    expect(await resumeSafety(dev.ctx, { tracker })).toEqual({ checkId: null, tracking: false });
    expect(tracker.running).toBeNull();
  });

  it('MOB-SAFE-03 CCWIS refuses points for a visit without consent', async () => {
    const c = cpsCase(server);
    const r = await checkIn(dev.ctx, { caseKind: 'cps', caseId: c.id, expectedMinutes: 60, shareLocation: false });
    if (!r.ok) throw new Error('check-in');
    await dev.engine.syncNow('submit');
    const res = await dev.api.commands([
      {
        commandId: '0193aaaa-0000-7000-8000-0000000000a1',
        type: 'location.track',
        deviceSeq: 99,
        caseRef: null,
        recordId: r.checkId,
        dependsOn: [],
        baseVersion: null,
        capturedAt: '2026-12-03T09:00:00-06:00',
        deviceClockOffsetMs: 0,
        payload: { reason: 'tracking', activityId: r.checkId, points: [] },
      },
    ]);
    expect(res.results[0]).toMatchObject({ result: 'rejected', error: { details: [{ code: 'NO_CONSENT' }] } });
  });

  it('MOB-SAFE-02 queues the emergency before the dialer opens, adds a fresh position and alerts the supervisor once', async () => {
    const c = cpsCase(server);
    const r = await checkIn(dev.ctx, { caseKind: 'cps', caseId: c.id, expectedMinutes: 60, shareLocation: false });
    if (!r.ok) throw new Error('check-in');
    await dev.engine.syncNow('submit');
    await sw(server, '/switches', { offline: true });

    const events: string[] = [];
    const launcher: Launcher = {
      async dial(n) {
        events.push(`dial ${n}; queued ${(await outbox.listByState(dev.db, ['queued'])).filter((i) => i.type === 'location.track').length}`);
        return true;
      },
      async open() {
        return true;
      },
    };
    const locator: EmergencyLocator = {
      async lastKnown() {
        return at(dev, -2, 39.1, -89.1);
      },
      async current() {
        return at(dev, 0, 39.2, -89.2);
      },
    };
    const res = await startEmergency(dev.ctx, { launcher, locator }, '911');
    if (!res.ok) throw new Error('emergency');
    expect(events).toEqual(['dial 911; queued 1']);
    expect(res).toMatchObject({ dialed: true, locationQueued: true });
    const items = await outbox.listForRecord(dev.db, res.emergencyId);
    expect(items.map((i) => (i.payload as { points: { latitude: number }[] }).points[0]!.latitude)).toEqual([39.1, 39.2]);
    expect(items[0]).toMatchObject({ priority: outbox.PRIORITY.safety, caseKind: null, dependsOn: [] });
    expect(items[0]!.payload).toMatchObject({ reason: 'emergency', activityId: r.checkId, emergencyId: res.emergencyId, called: '911' });
    expect(await emergencySent(dev.db, res.emergencyId)).toBe(false);

    // With any connection the location reaches CCWIS and the supervisor is alerted, once.
    await sw(server, '/switches', { offline: false });
    await dev.engine.syncNow('network');
    expect(await emergencySent(dev.db, res.emergencyId)).toBe(true);
    expect(emergenciesOn(server)[res.emergencyId]).toMatchObject({ called: '911', supervisorId: c.supervisorId, activityId: r.checkId });
    expect(emergenciesOn(server)[res.emergencyId]!.points).toHaveLength(2);
    const alerts = supervisorNotes(server, 'safety-emergency');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ priority: 'urgent', subject: 'Emergency alert', recordId: c.id });
  });

  it('MOB-SAFE-02 calls the supervisor on the work phone CCWIS holds, and still alerts without a position', async () => {
    const contacts = await emergencyContacts(dev.db);
    expect(contacts).toEqual([
      { kind: '911', label: 'Call 911', dial: '911' },
      { kind: 'supervisor', label: 'Call your supervisor', dial: '5550100150', name: 'Casey Whitfield' },
    ]);
    const dialed: string[] = [];
    const res = await startEmergency(
      dev.ctx,
      {
        launcher: { dial: async (n) => (dialed.push(n), true), open: async () => true },
        locator: { lastKnown: async () => null, current: async () => null },
      },
      'supervisor',
    );
    expect(res).toMatchObject({ ok: true, dialed: true, locationQueued: false });
    expect(dialed).toEqual(['5550100150']);
    await dev.engine.syncNow('submit');
    expect(supervisorNotes(server, 'safety-emergency')).toHaveLength(1);

    // Without a supervisor phone on the device's cases, only 911 is offered.
    await dev.db.run(`UPDATE case_record SET payload = json_set(payload, '$.supervisor.phone', NULL)`);
    expect((await emergencyContacts(dev.db)).map((c) => c.kind)).toEqual(['911']);
    expect(await startEmergency(dev.ctx, { launcher: { dial: async () => true, open: async () => true }, locator: { lastKnown: async () => null, current: async () => null } }, 'supervisor')).toEqual({
      ok: false,
      reason: 'no-supervisor-phone',
    });
  });

  it('MOB-GEO-01 opens the visit address in the maps app and logs the hand-off', async () => {
    const c = cpsCase(server);
    const opened: string[] = [];
    const launcher: Launcher = { dial: async () => true, open: async (u) => (opened.push(u), true) };
    const r = await openDirections(dev.ctx, { launcher, platform: 'android' }, { caseKind: 'cps', caseId: c.id });
    expect(r).toEqual({ ok: true, url: directionsUrl(c.visitAddress!, 'android') });
    expect(opened).toEqual([directionsUrl(c.visitAddress!, 'android')]);
    const audit = (await outbox.listAll(dev.db)).find((i) => i.type === 'ui.event');
    expect(audit?.payload).toMatchObject({ entityType: 'case', entityId: c.id, event: 'navigation-opened' });
    // Nothing but the address leaves the app.
    expect(opened[0]).not.toContain(c.caseNumber);

    const noAddress = server.state.cases.find((x) => x.workerId === server.user('worker1').id && x.status === 'open' && !x.visitAddress);
    if (noAddress) {
      expect(await openDirections(dev.ctx, { launcher, platform: 'ios' }, { caseKind: noAddress.kind, caseId: noAddress.id })).toEqual({ ok: false, reason: 'no-address' });
      // The worker can type an address instead (MA11 b).
      expect((await openDirections(dev.ctx, { launcher, platform: 'ios' }, { caseKind: noAddress.kind, caseId: noAddress.id, address: '1 Main St' })).ok).toBe(true);
    }
    const failing: Launcher = { dial: async () => true, open: async () => false };
    expect(await openDirections(dev.ctx, { launcher: failing, platform: 'ios' }, { caseKind: 'cps', caseId: c.id })).toEqual({ ok: false, reason: 'not-opened' });
  });
});
