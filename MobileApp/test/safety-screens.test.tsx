import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { FakeServer } from '../fake-server/src/server';
import * as brief from '../src/core/db/repos/briefcase';
import * as outbox from '../src/core/db/repos/outbox';
import { listAlerts, markAllAlertsRead, unreadCount } from '../src/features/notifications';
import { routes } from '../src/features/routes';
import { LocationSink, safetyRepo, setSafetyDevice, type SafetyDevice } from '../src/features/safety';
import AlertScreen from '../src/app/(app)/alerts/[id]';
import AlertsScreen from '../src/app/(app)/alerts/index';
import CheckInScreen from '../src/app/(app)/safety/check-in';
import DirectionsScreen from '../src/app/(app)/safety/directions';
import SafetyScreen from '../src/app/(app)/safety/index';
import { createDevice, sw, type TestDevice } from './device';

/**
 * Screens for visit safety, directions and alerts (MOB-SAFE-01..03, MOB-GEO-01, MOB-NOTE-01..03),
 * rendered against a simulated phone (sql.js store, fake CCWIS server). The router and the session
 * hooks are replaced by small stand-ins; everything else is the app's own code.
 */

jest.mock('expo-router', () => {
  const nav = { push: jest.fn(), replace: jest.fn() };
  return {
    __nav: nav,
    Stack: { Screen: () => null },
    useRouter: () => nav,
    useLocalSearchParams: jest.fn(() => ({})),
  };
});

jest.mock('@/runtime/SessionProvider', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const holder: { session: unknown } = { session: null };
  return {
    __holder: holder,
    useAppSession: () => holder.session,
    useLiveQuery: (query: (s: unknown) => Promise<unknown>, _tables: readonly string[], deps: readonly unknown[]) => {
      const [state, setState] = React.useState<{ data: unknown; error: Error | null }>({ data: undefined, error: null });
      const [tick, setTick] = React.useState(0);
      const s = holder.session as { db: { onChange(fn: () => void): () => void } };
      React.useEffect(() => s.db.onChange(() => setTick((n: number) => n + 1)), [s]);
      React.useEffect(() => {
        let live = true;
        query(s).then(
          (data) => live && setState({ data, error: null }),
          (e: Error) => live && setState({ data: undefined, error: e }),
        );
        return () => {
          live = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [tick, ...deps]);
      const reload = React.useCallback(() => setTick((n: number) => n + 1), []);
      return { ...state, loading: state.data === undefined && !state.error, reload };
    },
  };
});

jest.mock('@/platform/launcher', () => ({ openAppSettings: jest.fn(async () => true), launcher: {}, devicePlatform: () => 'ios' }));

const router = jest.requireMock('expo-router') as { __nav: { push: jest.Mock; replace: jest.Mock }; useLocalSearchParams: jest.Mock };
const holder = (jest.requireMock('@/runtime/SessionProvider') as { __holder: { session: unknown } }).__holder;

function fakeDevice(dev: TestDevice) {
  const calls: string[] = [];
  let running: string | null = null;
  const device: SafetyDevice = {
    reminders: { schedule: async () => 'reminder-1', cancel: async (id) => void calls.push(`cancel:${id}`) },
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
    locator: { lastKnown: async () => ({ time: dev.clock.now(), latitude: 39.78, longitude: -89.65, accuracy: 8 }), current: async () => null },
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
    sink: new LocationSink(() => dev.ctx),
    storeOpen: () => true,
  };
  return { device, calls };
}

describe('visit safety, directions and alerts screens', () => {
  let server: FakeServer;
  let dev: TestDevice;

  beforeEach(async () => {
    server = new FakeServer();
    dev = await createDevice(server);
    await dev.engine.syncNow('sign-in');
    holder.session = { db: dev.db, ctx: dev.ctx, engine: dev.engine, clock: dev.clock };
    router.__nav.push.mockClear();
    router.__nav.replace.mockClear();
    router.useLocalSearchParams.mockReturnValue({});
  });

  afterEach(() => {
    setSafetyDevice(null);
    dev.engine.stop();
  });

  const myCase = async () => (await brief.listCases(dev.db)).find((c) => c.kind === 'cps' && c.data.visitAddress && c.data.supervisor?.phone)!;

  it('MOB-SAFE-02 shows the emergency control with 911 and the supervisor, and starts check-in when no visit is open', async () => {
    const c = await myCase();
    await render(<SafetyScreen />);
    expect(await screen.findByText('No visit in progress')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Call 911' })).toBeTruthy();
    expect(screen.getByRole('button', { name: `Call your supervisor, ${c.data.supervisor!.name}` })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Check in to a visit' }));
    expect(router.__nav.push).toHaveBeenCalledWith('/safety/check-in');
  });

  it('MOB-SAFE-02 pressing Call 911 saves the alert with the location, then opens the dialer', async () => {
    const f = fakeDevice(dev);
    setSafetyDevice(f.device);
    await sw(server, '/switches', { offline: true });
    await render(<SafetyScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Call 911' }));
    expect(await screen.findByText(/Emergency alert saved\. It goes to your supervisor as soon as the phone has a connection\. Your location goes with it\./)).toBeTruthy();
    expect(f.calls).toEqual(['dial:911']);
    const [e] = await safetyRepo.listEmergencies(dev.db);
    expect(e).toMatchObject({ called: '911' });
    expect((await outbox.listForRecord(dev.db, e!.id)).map((i) => i.type)).toEqual(['location.track']);
  });

  it('MOB-SAFE-01, -03 checks in from a case with a quick duration and location sharing', async () => {
    const f = fakeDevice(dev);
    setSafetyDevice(f.device);
    const c = await myCase();
    router.useLocalSearchParams.mockReturnValue({ kind: 'cps', caseId: c.id });
    await render(<CheckInScreen />);
    expect(await screen.findByText(`${c.data.caseNumber} · ${c.data.caseLabel}`)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: '1 h 30 min' }));
    await fireEvent(screen.getByLabelText('Share my location with my supervisor during this visit'), 'valueChange', true);
    await fireEvent.press(screen.getByRole('button', { name: 'Check in' }));
    await waitFor(() => expect(router.__nav.replace).toHaveBeenCalledWith('/safety'));
    const open = (await safetyRepo.openCheck(dev.db))!;
    expect(open).toMatchObject({ caseKind: 'cps', caseId: c.id, locationConsent: true, reminderId: 'reminder-1' });
    expect(Date.parse(open.expectedEndAt) - Date.parse(open.checkedInAt)).toBe(90 * 60_000);
    expect(await f.device.tracker.isRunning()).toBe(true);
  });

  it('MOB-SAFE-01 refuses a duration outside the range and says why', async () => {
    const c = await myCase();
    router.useLocalSearchParams.mockReturnValue({ kind: 'cps', caseId: c.id });
    await render(<CheckInScreen />);
    await fireEvent.changeText(await screen.findByLabelText('Expected length in minutes'), '0');
    expect(screen.getByText('Enter how long the visit will take, in whole minutes from 1 to 1,440.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Check in' })).toBeDisabled();
  });

  it('MOB-SAFE-01 without a case asks which case, and without notifications says the reminder is off', async () => {
    const c = await myCase();
    await render(<CheckInScreen />);
    expect(await screen.findByText('Which case are you visiting?')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: new RegExp(`^${c.data.caseNumber} · `) }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Check in' }));
    await waitFor(() => expect(router.__nav.replace).toHaveBeenCalledWith('/safety?reminder=0'));
    expect((await safetyRepo.openCheck(dev.db))?.caseId).toBe(c.id);
  });

  it('MOB-SAFE-01 shows the visit in progress and checks out', async () => {
    const c = await myCase();
    const f = fakeDevice(dev);
    setSafetyDevice(f.device);
    router.useLocalSearchParams.mockReturnValue({ kind: 'cps', caseId: c.id });
    await render(<CheckInScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Check in' }));
    await waitFor(() => expect(router.__nav.replace).toHaveBeenCalled());
    screen.unmount();

    router.useLocalSearchParams.mockReturnValue({});
    await render(<SafetyScreen />);
    expect(await screen.findByText(`${c.data.caseNumber} · ${c.data.caseLabel}`)).toBeTruthy();
    expect(screen.getByText('In progress')).toBeTruthy();
    expect(screen.getByText('1 h left')).toBeTruthy();
    expect(screen.getByText('Not shared for this visit')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Check out' }));
    expect(await screen.findByText('No visit in progress')).toBeTruthy();
    expect(await screen.findByText('Recent visits')).toBeTruthy();
    expect(f.calls).toContain('cancel:reminder-1');
  });

  it('MOB-GEO-01 opens the visit address in Maps, or an address the worker types', async () => {
    const c = await myCase();
    const f = fakeDevice(dev);
    setSafetyDevice(f.device);
    router.useLocalSearchParams.mockReturnValue({ kind: 'cps', caseId: c.id });
    await render(<DirectionsScreen />);
    const field = await screen.findByDisplayValue(c.data.visitAddress!);
    await fireEvent.press(screen.getByRole('button', { name: 'Open in Maps' }));
    await waitFor(() => expect(f.calls).toEqual([`open:https://maps.apple.com/directions?destination=${encodeURIComponent(c.data.visitAddress!)}&mode=driving`]));
    await fireEvent.changeText(field, '100 Main St, Springfield');
    await fireEvent.press(screen.getByRole('button', { name: 'Open in Maps' }));
    await waitFor(() => expect(f.calls[1]).toBe(`open:https://maps.apple.com/directions?destination=${encodeURIComponent('100 Main St, Springfield')}&mode=driving`));
  });

  it('MOB-NOTE-01 lists alerts with what is unread and marks them all read', async () => {
    const before = await unreadCount(dev.db);
    expect(before).toBeGreaterThan(0);
    const [first] = await listAlerts(dev.db);
    await render(<AlertsScreen />);
    expect(await screen.findByText(`${before} unread alert${before === 1 ? '' : 's'}`)).toBeTruthy();
    expect(screen.getAllByText(first!.subject).length).toBeGreaterThan(0);
    await fireEvent.press(screen.getByRole('button', { name: 'Mark all read' }));
    expect(await screen.findByText('All read')).toBeTruthy();
    expect(await unreadCount(dev.db)).toBe(0);
  });

  it('MOB-NOTE-02 an assignment alert shows the response time, call number, location and report type, and opens the case', async () => {
    const other = server.state.cases.find((x) => x.kind === 'cps' && x.workerId === server.user('worker2').id && x.status === 'open' && !x.restricted && x.intakeSummary)!;
    await markAllAlertsRead(dev.ctx);
    await sw(server, '/alerts/assign', { caseKind: 'cps', caseId: other.id, to: 'worker1' });
    await dev.engine.syncNow('foreground');
    const alert = (await listAlerts(dev.db)).find((a) => a.type === 'assignment' && a.recordId === other.id)!;
    router.useLocalSearchParams.mockReturnValue({ id: alert.id });
    await render(<AlertScreen />);
    expect(await screen.findByText(`Assigned to you: ${other.caseNumber}`)).toBeTruthy();
    expect(screen.getByLabelText(`Call number: ${other.intakeSummary!.reportNumber}`)).toBeTruthy();
    expect(screen.getByLabelText(`Location: ${other.visitAddress}`)).toBeTruthy();
    expect(screen.getByLabelText(`Report type: ${other.pathway}`)).toBeTruthy();
    expect(screen.getByLabelText(/^Response time: /)).toBeTruthy();
    await waitFor(async () => expect((await listAlerts(dev.db)).find((a) => a.id === alert.id)?.read).toBe(true));
    await fireEvent.press(screen.getByRole('button', { name: 'Open case' }));
    expect(router.__nav.push).toHaveBeenCalledWith(routes.case('cps', other.id));
  });
});
