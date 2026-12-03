import './mocks';
import { act, fireEvent, screen, waitFor } from 'expo-router/testing-library';
import { openApp, settle, signedIn, size } from './harness';

/** Lock and unlock (MOB-AUTH-02, -03). */
beforeEach(() => size(390, 844));

jest.setTimeout(30000);

it('covers the app with the unlock screen when it locks, and returns to the same place', async () => {
  const { p } = await signedIn();
  const r = await openApp('/sync');
  expect(await screen.findByText('Low-bandwidth mode')).toBeTruthy();
  await act(async () => {
    await p.session.lock();
  });
  await settle();
  expect(await screen.findByText('Locked')).toBeTruthy();
  // The app behind the lock is hidden from screen readers.
  expect(screen.queryByText('Low-bandwidth mode')).toBeNull();
  for (const d of '284913') {
    await fireEvent.press(screen.getByLabelText(d));
  }
  await waitFor(() => expect(screen.queryByText('Locked')).toBeNull(), { timeout: 15000 });
  expect(r.getPathname()).toBe('/sync');
});

