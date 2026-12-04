import path from 'node:path';
import * as RN from 'react-native';
import { router } from 'expo-router';
import { act, renderRouter } from 'expo-router/testing-library';
import { StandInServer } from '../stand-in-ccwis/src/server';
import { phone } from '../phone';

/**
 * Screen test harness: the real routes (src/app) on a simulated phone signed in to the stand-in CCWIS,
 * at phone and tablet sizes (Project Documentation §13: phones and tablets, portrait and landscape).
 */
/** The simulated phone the mocked appSession() returns. */
export const holder: { current: ReturnType<typeof phone> | null } = { current: null };

export const APP = path.resolve(__dirname, '../../src/app');

/** Sets the window size the app sees (useWindowDimensions reads Dimensions). */
export function size(width: number, height: number) {
  const dims = { width, height, scale: 2, fontScale: 1 };
  RN.Dimensions.set({ window: dims, screen: dims });
}

export async function signedIn() {
  const server = new StandInServer();
  const p = phone(server, { name: 'worker1' });
  holder.current = p;
  await p.session.start();
  await p.session.signIn();
  await p.session.setPin('284913', false);
  await p.session.backgroundEngine()!.syncNow('manual');
  return { server, p };
}

/**
 * Renders the app at a path. The router keeps its navigation state between renders in one test file,
 * so the test navigates to the path when the render did not start there.
 */
export async function openApp(url: string) {
  const r = await renderRouter(APP, { initialUrl: url });
  await settle();
  if (r.getPathname() !== url) {
    await act(async () => {
      router.replace(url as never);
    });
    await settle();
  }
  return r;
}

/** Lets the store, the stand-in CCWIS and React settle (the router test harness runs fake timers). */
export async function settle(ms = 200) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}


