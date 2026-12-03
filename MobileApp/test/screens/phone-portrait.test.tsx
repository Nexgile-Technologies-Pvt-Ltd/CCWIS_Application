import './mocks';
import { fireEvent, screen } from 'expo-router/testing-library';
import { openApp, settle, signedIn, size } from './harness';

/** The shell's main screens on a phone portrait (390 x 844), Project Documentation §13. */
const WIDTH = 390;
const HEIGHT = 844;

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
  const rows = await screen.findAllByLabelText(/^CPS-.*Calder family/);
  await fireEvent.press(rows[0]!);
  await settle();
  expect(await screen.findByText('Intake summary')).toBeTruthy();
  expect(screen.getByLabelText('Read the intake summary aloud')).toBeTruthy(); // MOB-VIS-09
  expect(screen.getByText(/People \(/)).toBeTruthy();
  expect(r.getPathname()).toMatch(/^\/case\/cps\//);
});
