import { StandInServer } from '../../../test/stand-in-ccwis/src/server';
import type { StandInPush } from '../../../test/stand-in-ccwis/src/features/alerts';
import * as brief from '@/core/db/repos/briefcase';
import { createDevice, ORIGIN, sw, type TestDevice } from '../../../test/device';
import { alertTarget, assignmentDetails, listAlerts, markAlertRead, markAllAlertsRead, unreadCount } from './alerts';
import { CHANNELS, LOCKED_SCREEN_TEXT, needsSync, pushTarget, reminderData } from './push';
import { openedNotificationHref } from './opened';
import { setAlertsDevice, type AlertsDevice } from './device';
import { notificationsFeature } from './index';
import { menuLinks } from '../registry';
import { routes } from '../routes';
import type { UnlockedSession } from '@/runtime/session';

async function pushesOf(server: StandInServer): Promise<StandInPush[]> {
  const res = await server.fetch(`${ORIGIN}/__stand-in/alerts/pushes`);
  return ((await res.json()) as { pushes: StandInPush[] }).pushes;
}

async function registerWithToken(dev: TestDevice, token: string) {
  await dev.api.registerDevice({
    deviceId: dev.deviceId,
    platform: 'android',
    osVersion: '16',
    appVersion: '1.0.0',
    model: null,
    mdmId: null,
    pushToken: token,
  });
}

describe('push routing (MOB-NOTE-02, MOB-NOTE-03)', () => {
  it('MOB-NOTE-02 opens Alerts after a sync for a CCWIS push, and the visit for a local reminder', () => {
    expect(pushTarget({})).toEqual({ screen: 'alerts' });
    expect(pushTarget(undefined)).toEqual({ screen: 'alerts' });
    expect(pushTarget(reminderData('c1'))).toEqual({ screen: 'safety', checkId: 'c1' });
    expect(needsSync(pushTarget({}))).toBe(true);
    expect(needsSync(pushTarget(reminderData('c1')))).toBe(false);
  });

  it('MOB-NOTE-03 delivers alerts on a high-importance channel', () => {
    expect(CHANNELS.alerts.importance).toBe('high');
    expect(CHANNELS.safety.importance).toBe('high');
    expect(LOCKED_SCREEN_TEXT).toBe('New item');
  });
});

describe('alerts against the stand-in CCWIS', () => {
  let server: StandInServer;
  let dev: TestDevice;

  beforeEach(async () => {
    server = new StandInServer();
    dev = await createDevice(server);
    await dev.engine.syncNow('sign-in');
  });

  afterEach(() => dev.engine.stop());

  it('MOB-NOTE-01 shows the worker’s CCWIS notifications, newest first, and keeps read marks across syncs', async () => {
    let alerts = await listAlerts(dev.db);
    const mine = server.state.notifications.filter((n) => n.userId === server.user('worker1').id);
    expect(alerts.map((a) => a.id).sort()).toEqual(mine.map((n) => n.id).sort());
    expect(alerts.map((a) => Date.parse(a.receivedAt))).toEqual([...alerts.map((a) => Date.parse(a.receivedAt))].sort((a, b) => b - a));
    expect(await unreadCount(dev.db)).toBe(mine.length);

    await markAlertRead(dev.ctx, alerts[0]!.id);
    expect(await unreadCount(dev.db)).toBe(mine.length - 1);
    await dev.engine.syncNow('interval');
    alerts = await listAlerts(dev.db);
    expect(alerts.find((a) => a.id === alerts[0]!.id)?.read).toBe(true);
    await markAllAlertsRead(dev.ctx);
    expect(await unreadCount(dev.db)).toBe(0);
  });

  it('MOB-NOTE-01 opens the record an alert names when it is on the device', async () => {
    const c = server.state.cases.find((x) => x.kind === 'cps' && x.workerId === server.user('worker1').id && x.status === 'open')!;
    expect(await alertTarget(dev.db, { recordType: 'investigation', recordId: c.id })).toEqual({ kind: 'case', caseKind: 'cps', caseId: c.id, onDevice: true });
    expect(await alertTarget(dev.db, { recordType: 'investigation.case', recordId: c.id })).toMatchObject({ kind: 'case', onDevice: true });
    expect(await alertTarget(dev.db, { recordType: 'casework.service-case', recordId: c.id })).toMatchObject({ kind: 'case', caseKind: 'service', onDevice: false });
    const person = c.people[0]!.personId;
    expect(await alertTarget(dev.db, { recordType: 'person', recordId: person })).toEqual({ kind: 'person', personId: person, onDevice: true });
    expect(await alertTarget(dev.db, { recordType: 'finance.payment-run', recordId: c.id })).toEqual({ kind: 'none' });
    expect(await alertTarget(dev.db, { recordType: null, recordId: null })).toEqual({ kind: 'none' });
  });

  it('MOB-NOTE-02 a new assignment pushes "New item" with no case data; after the sync the alert opens the case with its details', async () => {
    await registerWithToken(dev, 'fcm-token-worker1');
    const other = server.state.cases.find((x) => x.kind === 'cps' && x.workerId === server.user('worker2').id && x.status === 'open' && !x.restricted)!;
    await sw(server, '/alerts/assign', { caseKind: 'cps', caseId: other.id, to: 'worker1' });

    const [push] = await pushesOf(server);
    expect(push).toMatchObject({ token: 'fcm-token-worker1', title: 'CCWIS Field', body: LOCKED_SCREEN_TEXT, data: {}, priority: 'high', channelId: CHANNELS.alerts.id });
    // MOB-SEC-05: nothing about the case or the people in the push.
    const text = JSON.stringify(push);
    expect(text).not.toContain(other.caseNumber);
    expect(text).not.toContain(other.caseLabel.split(' ')[0]);
    for (const p of other.people) if (p.person) expect(text).not.toContain(p.person.familyName);

    // Opening it: sync, then Alerts lists the assignment, which opens the case now on the device.
    expect(needsSync(pushTarget(push!.data))).toBe(true);
    await dev.engine.syncNow('foreground');
    const alert = (await listAlerts(dev.db)).find((a) => a.type === 'assignment')!;
    expect(alert).toMatchObject({ subject: `Assigned to you: ${other.caseNumber}`, recordId: other.id, read: false });
    const target = await alertTarget(dev.db, alert);
    expect(target).toEqual({ kind: 'case', caseKind: 'cps', caseId: other.id, onDevice: true });
    const stored = (await brief.getCase(dev.db, 'cps', other.id))!;
    expect(assignmentDetails(stored.data)).toEqual({
      caseNumber: other.caseNumber,
      caseLabel: other.caseLabel,
      responseTimer: stored.data.timers.find((t) => t.key === 'face-to-face') ?? stored.data.timers[0] ?? null,
      callNumber: other.intakeSummary?.reportNumber ?? null,
      location: other.visitAddress,
      pathway: other.pathway,
    });
  });

  it('MOB-NOTE-03 an emergency report pushes at once with high priority to the assigned investigator only', async () => {
    await registerWithToken(dev, 'fcm-token-worker1');
    const other = server.state.cases.find((x) => x.kind === 'cps' && x.workerId === server.user('worker2').id && x.status === 'open' && !x.restricted)!;
    await sw(server, '/alerts/assign', { caseKind: 'cps', caseId: other.id, to: 'worker1', emergency: true });
    const pushes = await pushesOf(server);
    expect(pushes).toHaveLength(1);
    expect(pushes[0]).toMatchObject({ userId: server.user('worker1').id, priority: 'high', body: LOCKED_SCREEN_TEXT });
    await dev.engine.syncNow('foreground');
    expect((await listAlerts(dev.db)).find((a) => a.type === 'assignment')?.priority).toBe('urgent');
  });

  it('MOB-NOTE-02 sends no push to a device without a token or a revoked one', async () => {
    const other = server.state.cases.find((x) => x.kind === 'cps' && x.workerId === server.user('worker2').id && x.status === 'open' && !x.restricted)!;
    await sw(server, '/alerts/assign', { caseKind: 'cps', caseId: other.id, to: 'worker1' });
    expect(await pushesOf(server)).toEqual([]);
    await registerWithToken(dev, 'fcm-token-worker1');
    server.state.devices[dev.deviceId]!.status = 'revoked';
    await sw(server, '/alerts/assign', { caseKind: 'cps', caseId: other.id, to: 'worker1' });
    expect(await pushesOf(server)).toEqual([]);
  });
});

describe('opening alerts and pushes (MOB-NOTE-01..03)', () => {
  let server: StandInServer;
  let dev: TestDevice;
  const session = () => ({ db: dev.db, engine: dev.engine, ctx: dev.ctx }) as unknown as UnlockedSession;

  beforeEach(async () => {
    server = new StandInServer();
    dev = await createDevice(server);
    await dev.engine.syncNow('sign-in');
  });

  afterEach(() => {
    setAlertsDevice(null);
    dev.engine.stop();
  });

  it('MOB-NOTE-02 opening an assignment push syncs, then opens that alert with the case details', async () => {
    await registerWithToken(dev, 'fcm-token-worker1');
    await markAllAlertsRead(dev.ctx);
    const other = server.state.cases.find((x) => x.kind === 'cps' && x.workerId === server.user('worker2').id && x.status === 'open' && !x.restricted)!;
    await sw(server, '/alerts/assign', { caseKind: 'cps', caseId: other.id, to: 'worker1' });
    const [push] = await pushesOf(server);

    const href = await openedNotificationHref(session(), push!.data);
    const alert = (await listAlerts(dev.db)).find((a) => a.type === 'assignment' && a.recordId === other.id)!;
    expect(href).toBe(routes.alert(alert.id));
    expect(href).toBe(`/alerts/${encodeURIComponent(alert.id)}`);
    expect(await brief.getCase(dev.db, 'cps', other.id)).not.toBeNull();
  });

  it('MOB-NOTE-01 with nothing new a push opens the alert list; a visit reminder opens visit safety; no store opens nothing', async () => {
    await markAllAlertsRead(dev.ctx);
    expect(await openedNotificationHref(session(), {})).toBe('/alerts');
    expect(await openedNotificationHref(session(), reminderData('c1'))).toBe('/safety');
    expect(await openedNotificationHref(null, {})).toBeNull();
  });

  it('MOB-NOTE-01 puts Alerts on the More tab with the unread count as its badge', async () => {
    const link = menuLinks().find((l) => l.key === 'alerts')!;
    expect(link).toMatchObject({ label: 'Alerts', href: '/alerts' });
    expect(await link.badge!(dev.ctx)).toBe(await unreadCount(dev.db));
    await markAllAlertsRead(dev.ctx);
    expect(await link.badge!(dev.ctx)).toBe(0);
  });

  it('MOB-NOTE-02 gives CCWIS the device push token, routes opened notifications, and re-registers a new token', async () => {
    expect(await notificationsFeature.pushToken!()).toBeNull();

    const navigated: string[] = [];
    let opened: ((data: Record<string, unknown>) => void) | null = null;
    let tokenChanged: (() => void) | null = null;
    const results = [false, true];
    let reRegisters = 0;
    let configured = 0;
    const device: AlertsDevice = {
      configure: async () => {
        configured += 1;
      },
      pushToken: async () => 'apns-token-1',
      onOpened: (l) => {
        opened = l;
        return () => undefined;
      },
      onTokenChanged: (l) => {
        tokenChanged = l;
        return () => undefined;
      },
      reRegister: async () => {
        reRegisters += 1;
        return results.shift() ?? true;
      },
      session,
      navigate: (href) => navigated.push(href),
    };
    setAlertsDevice(device);
    expect(await notificationsFeature.pushToken!()).toBe('apns-token-1');

    await notificationsFeature.onUnlocked!(session());
    await notificationsFeature.onUnlocked!(session());
    expect(configured).toBe(1);

    opened!(reminderData('c1'));
    await new Promise((r) => setTimeout(r, 0));
    expect(navigated).toEqual(['/safety']);

    // A new token while offline is sent again after the next unlock.
    tokenChanged!();
    await new Promise((r) => setTimeout(r, 0));
    expect(reRegisters).toBe(1);
    await notificationsFeature.onUnlocked!(session());
    await new Promise((r) => setTimeout(r, 0));
    expect(reRegisters).toBe(2);
    await notificationsFeature.onUnlocked!(session());
    expect(reRegisters).toBe(2);
  });
});
