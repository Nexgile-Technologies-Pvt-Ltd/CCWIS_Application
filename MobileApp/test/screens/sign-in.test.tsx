import './mocks';
import { screen, waitFor } from 'expo-router/testing-library';
import { StandInServer } from '../stand-in-ccwis/src/server';
import { phone } from '../phone';
import { holder, openApp, size } from './harness';

/** Online sign-in on a new device (MOB-AUTH-01). */
beforeEach(() => size(390, 844));

it('shows the sign-in screen on a new device', async () => {
  holder.current = phone(new StandInServer(), { name: 'worker1' });
  const r = await openApp('/sign-in');
  await waitFor(() => expect(holder.current!.session.getState().phase).toBe('signed-out'));
  expect(await screen.findByText('Sign in')).toBeTruthy();
  expect(screen.getByText(/Sign in with your agency account/)).toBeTruthy();
  expect(r.getPathname()).toBe('/sign-in');
});
