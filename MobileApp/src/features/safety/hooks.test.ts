import { StandInServer } from '../../../test/stand-in-ccwis/src/server';
import * as brief from '@/core/db/repos/briefcase';
import type { UnlockedSession } from '@/runtime/session';
import { createDevice, sw, type TestDevice } from '../../../test/device';
import { routes } from '../routes';
import { caseActions, featureTasks, menuLinks } from '../registry';
import { checkIn, checkOut } from './checkins';
import { setSafetyDevice, type SafetyDevice } from './device';
import { startEmergency } from './emergency';
import { LocationSink } from './location';
import { checkInCases, openVisitTask, safetyOverview } from './overview';
import { safetyFeature } from './index';
import type { EmergencyLocator, Launcher, LocationTracker, Position, VisitReminders } from './ports';
import * as repo from './repo';

const MIN = 60_000;

function fakeDevice(dev: TestDevice, opts: { storeOpen?: () => boolean } = {}) {
  const calls: string[] = [];
  const tracker: LocationTracker & { running: string | null } = {
    running: null,
    async start(id) {
      tracker.running = id;
      calls.push(`start:${id}`);
      return true;
    },
    async stop() {
      tracker.running = null;
      calls.push('stop');
    },
    async isRunning() {
      return tracker.running !== null;
    },
  };
  const reminders: VisitReminders = {
    async schedule() {
      return 'r1';
    },
    async cancel(id) {
      calls.push(`cancel:${id}`);
    },
    async cancelAll() {
      calls.push('cancelAll');
    },
  };
  const launcher: Launcher = {
    async dial(n) {
      calls.push(`dial:${n}`);
      return true;
    },
    async open(url) {
      calls.push(`open:${url}`);
      return true;
    },
  };
  const locator: EmergencyLocator = { lastKnown: async () => null, current: async () => null };
  let ctxOpen = true;
  const sink = new LocationSink(() => (ctxOpen ? dev.ctx : null));
  const device: SafetyDevice = { reminders, tracker, locator, launcher, platform: 'android', sink, storeOpen: opts.storeOpen ?? (() => true) };
  return { device, calls, tracker, sink, closeStore: () => (ctxOpen = false), openStore: () => (ctxOpen = true) };
}

const asSession = (dev: TestDevice) => ({ ctx: dev.ctx, db: dev.db, engine: dev.engine, clock: dev.clock }) as unknown as UnlockedSession;

const pos = (dev: TestDevice, offsetMin = 0): Position => ({ time: dev.clock.now() + offsetMin * MIN, latitude: 39.78, longitude: -89.65, accuracy: 10 });

describe('safety screens and session hooks (MOB-SAFE-01..03, MOB-GEO-01)', () => {
  let server: StandInServer;
  let dev: TestDevice;

  beforeEach(async () => {
    server = new StandInServer();
    dev = await createDevice(server);
    await dev.engine.syncNow('sign-in');
  });

  afterEach(() => {
    setSafetyDevice(null);
    dev.engine.stop();
  });

  const myCase = async () => (await brief.listCases(dev.db)).find((c) => c.kind === 'cps' && c.data.visitAddress)!;

  it('MOB-SAFE-01 offers check-in and directions on each case, and visit safety on the More tab', async () => {
    const c = await myCase();
    const actions = caseActions(c).filter((a) => a.key.startsWith('safety-'));
    expect(actions.map((a) => [a.label, a.href])).toEqual([
      ['Check in to a visit', routes.checkIn('cps', c.id)],
      ['Directions', routes.directions('cps', c.id)],
    ]);
    expect(routes.checkIn('cps', c.id)).toBe(`/safety/check-in?kind=cps&caseId=${encodeURIComponent(c.id)}`);
    expect(menuLinks().find((l) => l.key === 'safety')?.href).toBe('/safety');
  });

  it('MOB-SAFE-01 lists the cases to check in to by case number with their visit address', async () => {
    const cases = await checkInCases(dev.db);
    expect(cases.length).toBe((await brief.listCases(dev.db)).length);
    expect(cases.map((c) => c.caseNumber)).toEqual([...cases.map((c) => c.caseNumber)].sort((a, b) => a.localeCompare(b)));
    const c = await myCase();
    expect(cases.find((x) => x.id === c.id)?.address).toBe(c.data.visitAddress);
  });

  it('MOB-SAFE-01 shows the open visit on My Day, urgent once the check-out is overdue', async () => {
    expect(await openVisitTask(dev.ctx)).toBeNull();
    const c = await myCase();
    const r = await checkIn(dev.ctx, { caseKind: 'cps', caseId: c.id, expectedMinutes: 30, shareLocation: false });
    if (!r.ok) throw new Error('check-in failed');

    const tasks = (await featureTasks(dev.ctx)).filter((t) => t.key === 'safety-open-visit');
    expect(tasks).toEqual([
      {
        key: 'safety-open-visit',
        href: '/safety',
        label: 'Visit in progress: check out when you leave',
        detail: `${c.data.caseNumber} · ${c.data.caseLabel}`,
        dueAt: (await repo.getCheck(dev.db, r.checkId))!.expectedEndAt,
        urgent: false,
      },
    ]);
    const later = (min: number) => ({ db: dev.db, clock: { ...dev.clock, now: () => dev.clock.now() + min * MIN } });
    expect(await openVisitTask(later(25))).toMatchObject({ label: 'Visit ends soon: check out when you leave', urgent: false });
    expect(await openVisitTask(later(31))).toMatchObject({ label: 'Visit check-out is overdue', urgent: true });

    await checkOut(dev.ctx, r.checkId);
    expect(await openVisitTask(dev.ctx)).toBeNull();
  });

  it('MOB-SAFE-01 visit safety shows the visit, whether CCWIS has it, and recent visits', async () => {
    const c = await myCase();
    await sw(server, '/switches', { offline: true });
    const r = await checkIn(dev.ctx, { caseKind: 'cps', caseId: c.id, expectedMinutes: 45, shareLocation: true });
    if (!r.ok) throw new Error('check-in failed');
    await dev.engine.syncNow('submit');

    let o = await safetyOverview(dev.ctx);
    expect(o.open).toMatchObject({
      caseNumber: c.data.caseNumber,
      caseLabel: c.data.caseLabel,
      status: { phase: 'in-progress', minutesLeft: 45 },
      send: { checkIn: 'waiting', checkOut: null },
      pointsWaiting: 0,
    });
    expect(o.contacts.map((x) => x.kind)).toEqual(['911', 'supervisor']);

    await sw(server, '/switches', { offline: false });
    await dev.engine.syncNow('network');
    o = await safetyOverview(dev.ctx);
    expect(o.open?.send.checkIn).toBe('sent');

    await checkOut(dev.ctx, r.checkId);
    await dev.engine.syncNow('submit');
    o = await safetyOverview(dev.ctx);
    expect(o.open).toBeNull();
    expect(o.recent).toHaveLength(1);
    expect(o.recent[0]).toMatchObject({ status: { phase: 'checked-out' }, send: { checkIn: 'sent', checkOut: 'sent' } });
  });

  it('MOB-SAFE-02 visit safety shows when CCWIS has the emergency', async () => {
    const f = fakeDevice(dev);
    await sw(server, '/switches', { offline: true });
    const r = await startEmergency(dev.ctx, { launcher: f.device.launcher, locator: f.device.locator }, '911');
    if (!r.ok) throw new Error('emergency failed');
    expect(f.calls).toContain('dial:911');
    expect((await safetyOverview(dev.ctx)).emergencies).toEqual([expect.objectContaining({ sent: false })]);
    await sw(server, '/switches', { offline: false });
    await dev.engine.syncNow('network');
    const [e] = (await safetyOverview(dev.ctx)).emergencies;
    expect(e).toMatchObject({ emergency: { id: r.emergencyId, called: '911' }, sent: true });
  });

  it('MOB-SAFE-03 after unlock: writes points held while the store was closed and restarts tracking for a consented visit', async () => {
    const f = fakeDevice(dev);
    setSafetyDevice(f.device);
    const c = await myCase();
    const r = await checkIn(dev.ctx, { caseKind: 'cps', caseId: c.id, expectedMinutes: 60, shareLocation: true }, { tracker: f.tracker });
    if (!r.ok) throw new Error('check-in failed');
    await f.tracker.stop();
    f.closeStore();
    await f.sink.deliver([pos(dev, 0), pos(dev, 1)]);
    expect(f.sink.buffered()).toBe(2);

    f.openStore();
    await safetyFeature.onUnlocked!(asSession(dev));
    expect(f.sink.buffered()).toBe(0);
    expect((await repo.pointsOf(dev.db, r.checkId)).length).toBe(2);
    expect(f.tracker.running).toBe(r.checkId);
  });

  it('MOB-SAFE-03 a lock keeps the visit going; sign-out or erase stops location and the reminders', async () => {
    let open = true;
    const f = fakeDevice(dev, { storeOpen: () => open });
    setSafetyDevice(f.device);
    f.tracker.running = 'visit';
    safetyFeature.onLocked!();
    expect(f.calls).toEqual([]);

    open = false;
    f.closeStore();
    await f.sink.deliver([pos(dev)]);
    safetyFeature.onLocked!();
    await Promise.resolve();
    expect(f.calls).toEqual(expect.arrayContaining(['stop', 'cancelAll']));
    expect(f.sink.buffered()).toBe(0);
  });

  it('MOB-SAFE-01 without device pieces, unlock and lock do nothing and the services still queue', async () => {
    await expect(safetyFeature.onUnlocked!(asSession(dev))).resolves.toBeUndefined();
    expect(() => safetyFeature.onLocked!()).not.toThrow();
  });
});
