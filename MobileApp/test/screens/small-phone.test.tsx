import './mocks';
import { fireEvent, screen } from 'expo-router/testing-library';
import { openApp, settle, signedIn, size } from './harness';

/** The shell's main screens on a small phone (320 x 568), Project Documentation §13. */
const WIDTH = 320;
const HEIGHT = 568;

beforeEach(() => size(WIDTH, HEIGHT));

it('shows My Day with the sync state, figures, due items and cases', async () => {
  await signedIn();
  await openApp('/');
  expect((await screen.findAllByText('My Day')).length).toBe(2); // title and tab
  expect(await screen.findByText('Online')).toBeTruthy();
  expect(screen.getByText('My figures')).toBeTruthy();
  expect((await screen.findAllByText('Calder family')).length).toBeGreaterThan(0);
  expect(screen.getAllByText('Overdue').length).toBeGreaterThan(0);
});

it('opens a case from the briefcase with people and the intake summary', async () => {
  await signedIn();
  const r = await openApp('/cases');
  expect(await screen.findByRole('header', { name: 'Cases' })).toBeTruthy();
  const rows = await screen.findAllByLabelText(/^CPS-.*Calder family/);
  await fireEvent.press(rows[0]!);
  await settle();
  expect(await screen.findByText('Intake summary')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Check in to a visit' })).toBeTruthy();
  expect(screen.getByText('Check in to a visit').props.numberOfLines).toBe(1);
  expect(screen.getByText(/People \(/)).toBeTruthy();
  expect(r.getPathname()).toMatch(/^\/case\/cps\//);
  expect(screen.getByRole('header', { name: 'CPS case' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Refresh from CCWIS' })).toBeTruthy();
  expect(screen.queryByText('Refresh from CCWIS')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Go back' }));
  await settle();
  expect(r.getPathname()).toBe('/cases');
});
