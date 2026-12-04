import './mocks';
import { fireEvent, screen } from 'expo-router/testing-library';
import { syncPersonPhotos } from '@/features/media/documents';
import { openApp, settle, signedIn, size } from './harness';

// The WebView is a native view; the page it runs is tested in src/features/media/viewer/html.test.ts.
jest.mock('react-native-webview', () => {
  const { View } = jest.requireActual('react-native');
  return { __esModule: true, default: View };
});

/** The case's Documents screen and the in-app viewer (MOB-BRF-03), and the person photo (MOB-SUM-02). */
beforeEach(() => size(390, 844));

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

async function setUp() {
  const env = await signedIn();
  // The download link points at the stand-in CCWIS; the screen fetches it with the platform fetch.
  globalThis.fetch = ((url: RequestInfo | URL, init?: RequestInit) => env.server.fetch(String(url), init)) as typeof fetch;
  const worker = env.server.state.users.find((u) => u.username === 'worker1')!;
  const c = env.server.state.cases.find((x) => x.kind === 'cps' && x.workerId === worker.id && !x.restricted)!;
  return { ...env, c };
}

const TITLES = /^(Safety plan, signed|School attendance letter|Home exterior|Court order|Medical release \(being checked\))$/;

it('shows the shared loader until the case documents arrive', async () => {
  const { c, p } = await setUp();
  const api = p.session.session()!.api;
  const request = api.request.bind(api);
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => { finish = () => resolve(); });
  const spy = jest.spyOn(api, 'request').mockImplementation(async (method, path, opts) => {
    if (path.startsWith('/documents?')) await pending;
    return request(method, path, opts);
  });

  try {
    await openApp(`/media/documents?kind=cps&caseId=${c.id}`);
    expect(await screen.findByRole('progressbar', { name: 'Loading…' })).toBeTruthy();
    expect(screen.queryByText('No documents kept on this device')).toBeNull();

    finish();
    expect(await screen.findByText('Safety plan, signed')).toBeTruthy();
    expect(screen.queryByRole('progressbar', { name: 'Loading…' })).toBeNull();
  } finally {
    finish();
    spy.mockRestore();
  }
});

it('lists the case documents in CCWIS and keeps one in the vault for offline use', async () => {
  const { c } = await setUp();
  const r = await openApp(`/media/documents?kind=cps&caseId=${c.id}`);
  expect(await screen.findByText('Safety plan, signed')).toBeTruthy();
  expect(screen.getByText('Court order')).toBeTruthy();

  const titles = screen.getAllByText(TITLES).map((t) => t.props.children as string);
  const switches = screen.getAllByLabelText('Keep on this device');
  expect(switches).toHaveLength(titles.length);
  await fireEvent(switches[titles.indexOf('Safety plan, signed')]!, 'valueChange', true);
  await settle(500);

  expect(await screen.findByText('Opens offline.')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Open'));
  await settle();
  expect(r.getPathname()).toMatch(/^\/media\/documents\/[0-9a-f-]+$/);
  expect(await screen.findByText('Remove from this device')).toBeTruthy();
});

it('shows a scan that is still running and leaves it off the device', async () => {
  const { c, server } = await setUp();
  expect(c.id).toBe(server.state.cases[0]!.id); // the pending scan is seeded on the first case
  await openApp(`/media/documents?kind=cps&caseId=${c.id}`);
  expect(await screen.findByText('Being checked for viruses')).toBeTruthy();
  expect(screen.getByText('It can be kept once the check is done.')).toBeTruthy();
});

it('shows "photo on file" until the person photo is on the device, then the photo (MOB-SUM-02)', async () => {
  const { c, p, server } = await setUp();
  const person = c.people.find((x) => x.photoDocumentId)!;
  expect(person).toBeTruthy();
  await openApp(`/person/${person.personId}?kind=cps&caseId=${c.id}`);
  expect(await screen.findByText('A photo is on file in CCWIS. It shows here once it is on this device.')).toBeTruthy();

  // The briefcase sync fetches permitted photos into the vault (documents.ts syncPersonPhotos).
  const s = p.session.session()!;
  const fetchFn = ((url: RequestInfo | URL, init?: RequestInit) => server.fetch(String(url), init)) as typeof fetch;
  await syncPersonPhotos({ ...s.ctx, vault: s.vault }, { api: s.api, fetch: fetchFn, settings: () => s.settings });
  await settle(500);
  expect(await screen.findByLabelText(/^Photo of /)).toBeTruthy();
  expect(screen.queryByText(/A photo is on file/)).toBeNull();
});
