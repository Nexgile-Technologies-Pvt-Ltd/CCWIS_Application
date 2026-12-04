import './mocks';
import { router } from 'expo-router';
import { act, fireEvent, screen, waitFor } from 'expo-router/testing-library';
import { openApp, settle, signedIn, size } from './harness';

/** Lock and unlock (MOB-AUTH-02, -03). */
beforeEach(() => size(390, 844));

jest.setTimeout(30000);

it('covers a detail screen during an inactivity lock and opens My Day after PIN unlock', async () => {
  const { p } = await signedIn();
  const r = await openApp('/sync');
  expect(await screen.findByText('Low-bandwidth mode')).toBeTruthy();
  await act(async () => router.push('/search'));
  await settle();
  expect(r.getPathname()).toBe('/search');
  p.advance((p.session.session()!.settings.inactivityLockSeconds + 1) * 1000);
  await act(async () => {
    await p.session.checkInactivity();
  });
  await settle();
  expect(await screen.findByText('Locked')).toBeTruthy();
  // The app behind the lock is hidden from screen readers.
  expect(screen.queryByText('Search')).toBeNull();
  for (const d of '284913') {
    await fireEvent.press(screen.getByLabelText(d));
  }
  await waitFor(() => expect(screen.queryByText('Locked')).toBeNull(), { timeout: 15000 });
  await waitFor(() => expect(r.getPathname()).toBe('/'));
});

it('shows PIN guidance when biometrics are cancelled and opens My Day after biometric unlock', async () => {
  const { p } = await signedIn();
  const r = await openApp('/sync');
  const readKey = p.keyStore.get;
  const biometricPrompt = jest.spyOn(p.keyStore, 'get').mockImplementation(async (key, options) => {
    if (options?.requireAuthentication) throw new Error('Cancelled');
    return readKey(key, options);
  });
  try {
    await act(async () => {
      await p.session.setBiometric(true);
      await p.session.lock();
      await p.session.unlockWithBiometric('Unlock CCWIS Field');
    });
    expect(await screen.findByText('Use your PIN to unlock.')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  } finally {
    biometricPrompt.mockRestore();
  }
  await act(async () => {
    await p.session.unlockWithBiometric('Unlock CCWIS Field');
  });
  await waitFor(() => expect(r.getPathname()).toBe('/'));
});

