import './mocks';
import { fireEvent, screen } from 'expo-router/testing-library';
import { openApp, settle, signedIn, size } from './harness';

/** The shell's main screens on a tablet landscape (1366 x 1024), Project Documentation §13. */
const WIDTH = 1366;
const HEIGHT = 1024;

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

it('opens a case from the briefcase beside the list with people and the intake summary', async () => {
  await signedIn();
  const r = await openApp('/cases');
  const rows = await screen.findAllByLabelText(/^CPS-.*Calder family/);
  await fireEvent.press(rows[0]!);
  await settle();
  expect(await screen.findByText('Intake summary')).toBeTruthy();
  expect(screen.getByText(/People \(/)).toBeTruthy();
  expect(r.getPathname()).toBe('/cases');
});
