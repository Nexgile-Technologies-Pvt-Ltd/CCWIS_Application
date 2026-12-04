import './mocks';
import { fireEvent, screen } from 'expo-router/testing-library';
import * as brief from '@/core/db/repos/briefcase';
import * as outbox from '@/core/db/repos/outbox';
import { listAlerts, markAllAlertsRead, unreadCount } from '@/features/notifications';
import { routes } from '@/features/routes';
import { checkIn, LocationSink, safetyRepo, setSafetyDevice, type SafetyDevice } from '@/features/safety';
import type { UnlockedSession } from '@/runtime/session';
import { holder, openApp, settle, signedIn, size } from './harness';

/**
 * Visit safety, directions and alerts (MOB-SAFE-01..03, MOB-GEO-01, MOB-NOTE-01..03) on the real
 * routes, on a phone signed in to the stand-in CCWIS. The device pieces (reminders, location,
 * dialer, maps) are fakes that record what the app asked for.
 */

beforeEach(() => size(390, 844));
afterEach(() => {
  setSafetyDevice(null);
  // The router harness installs fake timers at each render. A store change notice scheduled before
  // that (during sign-in) would be lost with the old fake clock and the screens would stop
  // refreshing, so each test starts on real timers.
  jest.useRealTimers();
});

function fakeDevice(s: UnlockedSession, opts: { reminders?: boolean } = {}) {
  const calls: string[] = [];
  let running: string | null = null;
  const device: SafetyDevice = {
    reminders: {
      schedule: async () => (opts.reminders === false ? null : 'reminder-1'),
      cancel: async (id) => void calls.push(`cancel:${id}`),
    },
    tracker: {
      start: async (id) => {
        running = id;
        return true;
      },
      stop: async () => {
        running = null;
      },
      isRunning: async () => running !== null,
    },
    locator: { lastKnown: async () => ({ time: s.clock.now(), latitude: 39.78, longitude: -89.65, accuracy: 8 }), current: async () => null },
    launcher: {
      dial: async (n) => {
        calls.push(`dial:${n}`);
        return true;
      },
      open: async (url) => {
        calls.push(`open:${url}`);
        return true;
      },
    },
    platform: 'ios',
    sink: new LocationSink(() => s.ctx),
    storeOpen: () => true,
  };
  return { device, calls };
}

/**
 * A press handler's store write, the store's change notice (a zero-delay timer) and the screen's
 * re-read each need a turn of the harness's fake timers.
 */
async function flush() {
  const db = holder.current!.session.backgroundSession()!.db;
  for (let i = 0; i < 3; i++) {
    await settle();
    // Waits for the store's queue to drain (the handler's writes and the screen's reads).
    await db.get('SELECT 1');
  }
}

async function start(url: string, opts: { reminders?: boolean } = {}) {
  const { server, p } = await signedIn();
  const s = p.session.backgroundSession()!;
  const c = (await brief.listCases(s.db)).find((x) => x.kind === 'cps' && x.data.visitAddress && x.data.supervisor?.phone)!;
  const r = await openApp(url.replace(':caseId', encodeURIComponent(c.id)));
  // After the root layout has wired the real adapters, use the fakes.
  const f = fakeDevice(s, opts);
  setSafetyDevice(f.device);
  return { server, s, c, r, ...f };
}

it('MOB-SAFE-02 visit safety shows the emergency control with 911 and the supervisor', async () => {
  const { c } = await start('/safety');
  expect(await screen.findByText('No visit in progress')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Call 911' })).toBeTruthy();
  expect(screen.getByRole('button', { name: `Call your supervisor, ${c.data.supervisor!.name}` })).toBeTruthy();
});

it('MOB-SAFE-02 Call 911 saves the alert with the location before the dialer opens', async () => {
  const { s, calls } = await start('/safety');
  await fireEvent.press(await screen.findByRole('button', { name: 'Call 911' }));
  await flush();
  expect(calls).toEqual(['dial:911']);
  expect(await screen.findByText(/Your location goes with it\./)).toBeTruthy();
  const [e] = await safetyRepo.listEmergencies(s.db);
  expect(e).toMatchObject({ called: '911' });
  expect((await outbox.listForRecord(s.db, e!.id)).map((i) => i.type)).toEqual(['location.track']);
});

it('MOB-SAFE-01, -03 checks in from a case with a quick duration and location sharing, then checks out', async () => {
  const { s, c, r, calls } = await start('/safety/check-in?kind=cps&caseId=:caseId');
  expect(await screen.findByText(`${c.data.caseNumber} · ${c.data.caseLabel}`)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '1 h 30 min' }));
  await fireEvent(screen.getByLabelText('Share my location with my supervisor during this visit'), 'valueChange', true);
  await fireEvent.press(screen.getByRole('button', { name: 'Check in' }));
  await flush();
  const open = (await safetyRepo.openCheck(s.db))!;
  expect(open).toMatchObject({ caseKind: 'cps', caseId: c.id, locationConsent: true, reminderId: 'reminder-1' });
  expect(Date.parse(open.expectedEndAt) - Date.parse(open.checkedInAt)).toBe(90 * 60_000);

  // Visit safety now shows the visit in progress.
  expect(r.getPathname()).toBe('/safety');
  expect(await screen.findByText('In progress')).toBeTruthy();
  expect(screen.getByText('1 h 30 min left')).toBeTruthy();
  expect(screen.getByText('Shared with your supervisor until you check out')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Check out' }));
  await flush();
  expect(screen.getByText('No visit in progress')).toBeTruthy();
  expect(screen.getByText('Recent visits')).toBeTruthy();
  expect(calls).toContain('cancel:reminder-1');
  expect((await safetyRepo.getCheck(s.db, open.id))?.state).toBe('closed');
});

it('MOB-SAFE-01 refuses a duration outside the range and says why', async () => {
  await start('/safety/check-in?kind=cps&caseId=:caseId');
  await fireEvent.changeText(await screen.findByLabelText('Expected length in minutes'), '0');
  expect(screen.getByText('Enter how long the visit will take, in whole minutes from 1 to 1,440.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Check in' })).toBeDisabled();
});

it('MOB-SAFE-01 without a case asks which case; without notifications it says the reminder is off', async () => {
  const { s, c, r } = await start('/safety/check-in', { reminders: false });
  expect(await screen.findByText('Which case are you visiting?')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: new RegExp(`^${c.data.caseNumber} · `) }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Check in' }));
  await flush();
  expect((await safetyRepo.openCheck(s.db))?.caseId).toBe(c.id);
  expect(r.getPathname()).toBe('/safety');
  expect(await screen.findByText('Check-out reminder is off')).toBeTruthy();
});

it('MOB-SAFE-01 the case offers check-in and directions; My Day shows the visit in progress', async () => {
  const { s, c } = await start('/case/cps/:caseId');
  expect(await screen.findByLabelText('Check in to a visit')).toBeTruthy();
  expect(screen.getByLabelText('Directions')).toBeTruthy();
  await checkIn(s.ctx, { caseKind: 'cps', caseId: c.id, expectedMinutes: 30, shareLocation: false });
  await openApp('/');
  expect(await screen.findByText('Visit in progress: check out when you leave')).toBeTruthy();
});

it('MOB-GEO-01 opens the visit address in Maps, or an address the worker types', async () => {
  const { c, calls } = await start('/safety/directions?kind=cps&caseId=:caseId');
  const field = await screen.findByDisplayValue(c.data.visitAddress!);
  await fireEvent.press(screen.getByRole('button', { name: 'Open in Maps' }));
  await flush();
  expect(calls).toEqual([`open:https://maps.apple.com/directions?destination=${encodeURIComponent(c.data.visitAddress!)}&mode=driving`]);
  await fireEvent.changeText(field, '100 Main St, Springfield');
  await fireEvent.press(screen.getByRole('button', { name: 'Open in Maps' }));
  await flush();
  expect(calls[1]).toBe(`open:https://maps.apple.com/directions?destination=${encodeURIComponent('100 Main St, Springfield')}&mode=driving`);
});

it('MOB-NOTE-01 lists alerts with what is unread and marks them all read', async () => {
  const { s } = await start('/alerts');
  const unread = await unreadCount(s.db);
  expect(unread).toBeGreaterThan(0);
  expect(await screen.findByText(`${unread} unread alert${unread === 1 ? '' : 's'}`)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Mark all read' }));
  await flush();
  expect(screen.getByText('All read')).toBeTruthy();
  expect(await unreadCount(s.db)).toBe(0);
});

it('MOB-NOTE-02 an assignment alert shows the response time, call number, location and report type, and opens the case', async () => {
  const { server, p } = await signedIn();
  const s = p.session.backgroundSession()!;
  const other = server.state.cases.find((x) => x.kind === 'cps' && x.workerId === server.user('worker2').id && x.status === 'open' && !x.restricted)!;
  await markAllAlertsRead(s.ctx);
  const res = await server.fetch('http://stand-in.ccwis.test/__stand-in/alerts/assign', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ caseKind: 'cps', caseId: other.id, to: 'worker1' }),
  });
  expect(res.ok).toBe(true);
  await s.engine.syncNow('foreground');
  const alert = (await listAlerts(s.db)).find((a) => a.type === 'assignment' && a.recordId === other.id)!;
  const r = await openApp(routes.alert(alert.id));
  expect(await screen.findByText(`Assigned to you: ${other.caseNumber}`)).toBeTruthy();
  expect(screen.getByLabelText(`Call number: ${other.intakeSummary?.reportNumber ?? 'Not recorded'}`)).toBeTruthy();
  expect(screen.getByLabelText(`Location: ${other.visitAddress ?? 'Not recorded'}`)).toBeTruthy();
  expect(screen.getByLabelText(`Report type: ${other.pathway ?? 'Not recorded'}`)).toBeTruthy();
  expect(screen.getByLabelText(/^Response time: /)).toBeTruthy();
  await flush();
  expect((await listAlerts(s.db)).find((a) => a.id === alert.id)?.read).toBe(true);
  await fireEvent.press(screen.getByRole('button', { name: 'Open case' }));
  await flush();
  expect(r.getPathname()).toBe(routes.case('cps', other.id));
});

describe.each([
  ['small phone', 320, 568],
  ['phone landscape', 844, 390],
  ['tablet portrait', 820, 1180],
  ['tablet landscape', 1366, 1024],
])('on a %s (%i x %i)', (_name, width, height) => {
  beforeEach(() => size(width, height));

  it('MOB-SAFE-02 keeps the emergency control and check-in reachable', async () => {
    await start('/safety');
    expect(await screen.findByRole('button', { name: 'Call 911' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Check in to a visit' })).toBeTruthy();
  });

  it('MOB-NOTE-01 shows the alert list', async () => {
    await start('/alerts');
    expect(await screen.findByRole('button', { name: 'Mark all read' })).toBeTruthy();
  });
});
