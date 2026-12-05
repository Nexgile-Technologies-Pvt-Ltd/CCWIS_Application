import './mocks';
import { act, fireEvent, screen } from 'expo-router/testing-library';
import * as assessments from '@/features/forms/assessments/service';
import { routes } from '@/features/routes';
import { openApp, settle, signedIn, size } from './harness';

/** The shell's main screens on a phone portrait (390 x 844), Project Documentation §13. */
const WIDTH = 390;
const HEIGHT = 844;

beforeEach(() => size(WIDTH, HEIGHT));

it('shows My Day with the sync state, figures, due items and cases', async () => {
  await signedIn();
  const r = await openApp('/');
  expect((await screen.findAllByText('My Day')).length).toBe(2); // title and tab
  expect(screen.getByLabelText('My Day').props.accessibilityState.selected).toBe(true);
  expect(await screen.findByText('Online')).toBeTruthy();
  expect(screen.getByLabelText('Sync, Online, 0 waiting to send')).toBeTruthy();
  expect(screen.getByText('My figures')).toBeTruthy();
  expect((await screen.findAllByText('Calder family')).length).toBeGreaterThan(0);
  expect(screen.getAllByText('Overdue').length).toBeGreaterThan(0);
  const [dueCase] = screen.getAllByRole('button', { name: /^Open CPS-.*Calder family/ });
  await fireEvent.press(dueCase!);
  await settle();
  expect(r.getPathname()).toMatch(/^\/case\/cps\//);
  expect(await screen.findByText('Case actions')).toBeTruthy();
  expect(screen.queryByLabelText(/^Sync status,/)).toBeNull();
  expect(screen.getByLabelText('My Day').props.accessibilityState.selected).toBe(true);
  expect(screen.getByLabelText('Cases').props.accessibilityState.selected).toBe(false);
  await fireEvent.press(screen.getByLabelText('Sync, Online, 0 waiting to send'));
  await settle();
  expect(r.getPathname()).toBe('/sync');
  expect(screen.getByLabelText('Sync, Online, 0 waiting to send').props.accessibilityState.selected).toBe(true);
});

it('shows offline work in the tab and reserves a banner for sync problems that need action', async () => {
  const { p } = await signedIn();
  const engine = p.session.backgroundEngine()!;
  const original = engine.getStatus();
  const offline = { ...original, reachability: 'offline' as const, counts: { ...original.counts, unsent: 1, queued: 1 } };
  const getStatus = jest.spyOn(engine, 'getStatus').mockReturnValue(offline);
  const r = await openApp('/');
  expect(screen.getByLabelText('Sync, Offline, 1 waiting to send')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Offline. 1 waiting to send' })).toBeNull();

  getStatus.mockReturnValue({ ...offline, syncing: true, counts: { ...offline.counts, queued: 0, sending: 1 } });
  await act(() => engine.refreshCounts());
  expect(screen.getByLabelText('Sync, Syncing, 1 waiting to send')).toBeTruthy();

  getStatus.mockReturnValue({ ...offline, counts: { ...offline.counts, unsent: 2, attention: 1 } });
  await act(() => engine.refreshCounts());
  const banner = await screen.findByRole('button', { name: 'Needs attention: 1. 1 waiting to send' });
  await fireEvent.press(banner);
  await settle();
  expect(r.getPathname()).toBe('/sync');
});

it('opens a case from the briefcase with people and the intake summary', async () => {
  await signedIn();
  const r = await openApp('/cases');
  const rows = await screen.findAllByLabelText(/^CPS-.*Calder family/);
  await fireEvent.press(rows[0]!);
  await settle();
  expect(await screen.findByText('Intake summary')).toBeTruthy();
  expect(screen.getByLabelText('Read the intake summary aloud')).toBeTruthy(); // MOB-VIS-09
  expect(screen.getByText(/People \(/)).toBeTruthy();
  expect(r.getPathname()).toMatch(/^\/case\/cps\//);
  expect(screen.getByLabelText('Cases').props.accessibilityState.selected).toBe(true);
  expect(screen.getByLabelText('My Day').props.accessibilityState.selected).toBe(false);
  await fireEvent.press(screen.getByRole('button', { name: 'Go back' }));
  await settle();
  expect(r.getPathname()).toBe('/cases');
});

it('opens Alerts from More and announces its unread count', async () => {
  await signedIn();
  const r = await openApp('/more');
  const alerts = await screen.findByRole('button', { name: 'Alerts, 2 unread' });
  expect(screen.getByText('2')).toBeTruthy();
  await fireEvent.press(alerts);
  await settle();
  expect(r.getPathname()).toBe('/alerts');
});

it('hides the bottom navigation during photo and video capture and restores it on return', async () => {
  const { server } = await signedIn();
  const c = server.state.cases.find((record) => record.caseLabel === 'Calder family')!;
  const r = await openApp(routes.media({ kind: c.kind, caseId: c.id, ownerType: 'case', ownerId: c.id }));
  expect(screen.getByTestId('floating-navigation')).toBeTruthy();

  for (const label of ['Take a photo', 'Record a video']) {
    await fireEvent.press(await screen.findByRole('button', { name: label }));
    await settle();
    expect(r.getPathname()).toBe('/media/camera');
    expect(screen.queryByTestId('floating-navigation')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Go back' }));
    await settle();
    expect(r.getPathname()).toBe('/media');
    expect(screen.getByTestId('floating-navigation')).toBeTruthy();
  }
});

it('shows progress only on the draft action and requires an edit before saving again', async () => {
  const { server, p } = await signedIn();
  const session = p.session.session()!;
  const caseId = server.state.cases.find((c) => c.kind === 'cps' && c.caseLabel === 'Calder family')!.id;
  const [draft] = await assessments.listCaseAssessments(session.ctx, 'cps', caseId);
  const realSave = assessments.saveDraftToCcwis;
  let finish!: () => void;
  const pause = new Promise<void>((resolve) => { finish = resolve; });
  const save = jest.spyOn(assessments, 'saveDraftToCcwis').mockImplementationOnce(async (...args) => {
    await pause;
    return realSave(...args);
  });

  try {
    await openApp(routes.assessment('cps', caseId, draft!.id));
    const draftButton = () => screen.getByRole('button', { name: 'Save as a draft in CCWIS' });
    const submitButton = () => screen.getByRole('button', { name: 'Submit for approval' });
    const notes = await screen.findByLabelText('Describe the threats observed');

    expect(draftButton()).toBeDisabled();
    expect(submitButton()).toBeEnabled();
    await fireEvent.changeText(notes, 'Updated draft notes.');
    expect(draftButton()).toBeEnabled();

    await fireEvent.press(draftButton());
    expect(draftButton().props.accessibilityState).toMatchObject({ busy: true, disabled: true });
    expect(submitButton().props.accessibilityState).toMatchObject({ busy: false, disabled: true });

    finish();
    await screen.findByText('Saved. The draft is sent to CCWIS at the next sync.');
    expect(draftButton()).toBeDisabled();
    expect(submitButton()).toBeEnabled();
    await fireEvent.changeText(screen.getByLabelText('Describe the threats observed'), 'Another update to the draft.');
    expect(draftButton()).toBeEnabled();
  } finally {
    finish();
    save.mockRestore();
  }
});

it('returns a drawn signature to the assessment and keeps it when a replacement is cancelled', async () => {
  const { server, p } = await signedIn();
  const session = p.session.session()!;
  const caseId = server.state.cases.find((c) => c.kind === 'service' && c.caseLabel === 'Okafor family')!.id;
  const items = await assessments.listCaseAssessments(session.ctx, 'service', caseId);
  const { id } = items.find((a) => a.template === 'shelter-care-authorization')!;
  const path = `/forms/assessments/${id}`;
  const r = await openApp(`${path}?kind=service&caseId=${caseId}`);
  expect(screen.queryByLabelText(/^Sync status,/)).toBeNull();

  await fireEvent.press(await screen.findByRole('button', { name: 'Sign' }));
  await settle();
  expect(r.getPathname()).toBe(`${path}/draw-signature`);
  size(844, 390);
  expect(screen.getByLabelText('More')).toBeTruthy();
  const pad = screen.getByLabelText(/Signature pad\. Draw the signature/);
  await fireEvent(pad, 'layout', { nativeEvent: { layout: { width: 820, height: 260 } } });
  await fireEvent(pad, 'responderGrant', {
    nativeEvent: { locationX: 180, locationY: 120, timestamp: 1, touches: [], changedTouches: [] },
    touchHistory: { touchBank: [], numberActiveTouches: 0, indexOfSingleActiveTouch: -1, mostRecentTimeStamp: 1 },
  });
  await fireEvent.press(screen.getByRole('button', { name: 'Use this signature' }));
  size(WIDTH, HEIGHT);
  await settle(500);
  expect(r.getPathname()).toBe(path);
  expect(screen.getByLabelText(/: drawn signature$/)).toBeTruthy();

  await fireEvent.press(screen.getByRole('button', { name: 'Sign again' }));
  await settle();
  expect(screen.getByRole('button', { name: 'Use this signature' })).toBeDisabled();
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  await settle();
  expect(r.getPathname()).toBe(path);
  expect(screen.getByLabelText(/: drawn signature$/)).toBeTruthy();
});
