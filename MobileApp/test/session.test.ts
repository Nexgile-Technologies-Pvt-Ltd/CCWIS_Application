import { StandInServer } from './stand-in-ccwis/src/server';
import * as brief from '../src/core/db/repos/briefcase';
import * as outbox from '../src/core/db/repos/outbox';
import { KEYS } from '../src/core/security/keys';
import { SECURE_STORAGE_UNAVAILABLE } from '../src/runtime/session';
import { phone } from './phone';

const HOUR = 3_600_000;

async function settle(p: ReturnType<typeof phone>) {
  await p.session.backgroundEngine()?.syncNow('manual');
}

describe('session: sign-in, PIN, lock and erase (MOB-AUTH-01..06)', () => {
  it('first use: online sign-in, PIN, briefcase download and device registration', async () => {
    const server = new StandInServer();
    const p = phone(server, { name: 'worker1' });
    await p.session.start();
    expect(p.session.getState().phase).toBe('signed-out');
    await p.session.signIn();
    expect(p.session.getState().phase).toBe('set-pin');
    expect(await p.session.setPin('111111', true)).toBe(false);
    expect(p.session.getState().message).toMatch(/6 digits/);
    expect(await p.session.setPin('284913', true)).toBe(true);
    expect(p.session.getState().phase).toBe('unlocked');
    const s = p.session.session()!;
    expect((await brief.listCases(s.db)).length).toBe(4);
    expect(Object.values(server.state.devices).map((d) => d.platform)).toEqual(['android']);
    // The refresh token is sealed; the plain value is never in the key store.
    expect([...p.keyStore.data.values()].some((v) => Object.keys(server.state.tokens.refresh).includes(v))).toBe(false);
  });

  it('reports the work still waiting to the device list after a sync, and sends nothing while it is unchanged (C12)', async () => {
    const server = new StandInServer();
    const p = phone(server, { name: 'worker1' });
    await p.session.start();
    await p.session.signIn();
    await p.session.setPin('284913', false);
    // Registered at first use, with nothing waiting.
    expect(Object.values(server.state.devices)).toEqual([expect.objectContaining({ platform: 'android', pendingCount: 0 })]);

    // A note CCWIS refuses stays on the device in Needs attention; the next sync reports it waiting.
    const s = p.session.session()!;
    const [c] = await brief.listCases(s.db);
    server.state.switches.refuseNextNote = true;
    const at = new Date().toISOString();
    await outbox.enqueue(s.db, {
      commandId: '01a00000-0000-7000-8000-000000000010',
      type: 'contact.record',
      caseRef: { kind: c!.kind, id: c!.id },
      recordId: '01a00000-0000-7000-8000-000000000011',
      payload: {},
      capturedAt: at,
      clockOffsetMs: 0,
      now: at,
    });
    await settle(p);
    expect((await outbox.counts(s.db)).attention).toBe(1);
    expect(Object.values(server.state.devices)).toEqual([expect.objectContaining({ pendingCount: 1 })]);

    // Nothing changed since: no registration is sent (the switch would have failed it and been used up).
    server.state.switches.failDeviceRegistrations = 1;
    await settle(p);
    expect(server.state.switches.failDeviceRegistrations).toBe(1);
  });

  it('locks and unlocks offline with the PIN; sync then refreshes the token', async () => {
    const server = new StandInServer();
    const p = phone(server, { name: 'worker1' });
    await p.session.start();
    await p.session.signIn();
    await p.session.setPin('284913', false);
    await p.session.lock();
    expect(p.session.getState().phase).toBe('locked');
    expect(p.session.session()).toBeNull();
    await p.session.unlockWithPin('000000');
    expect(p.session.getState().message).toMatch(/9 attempts left/);
    await p.session.unlockWithPin('284913');
    expect(p.session.getState().phase).toBe('unlocked');
    await settle(p);
    const status = p.session.session()!.engine.getStatus();
    expect(status.reachability).toBe('online');
    expect(p.session.getState().needsSignIn).toBe(false);
  });

  it('locks after inactivity and after time in the background (MOB-AUTH-03)', async () => {
    const server = new StandInServer();
    const p = phone(server, { name: 'worker1' });
    await p.session.start();
    await p.session.signIn();
    await p.session.setPin('284913', false);
    p.advance(200_000);
    await p.session.checkInactivity();
    expect(p.session.getState().phase).toBe('unlocked');
    p.advance(120_000);
    await p.session.checkInactivity();
    expect(p.session.getState().phase).toBe('locked');

    await p.session.unlockWithPin('284913');
    p.session.appStateChanged('background');
    p.advance(30_000);
    p.session.appStateChanged('active');
    expect(p.session.getState().phase).toBe('unlocked');
    p.session.appStateChanged('background');
    p.advance(61_000);
    p.session.appStateChanged('active');
    await new Promise((r) => setTimeout(r, 0));
    expect(p.session.getState().phase).toBe('locked');
  });

  it('stays locked after the offline window until an online sign-in, keeping unsent work (MOB-AUTH-04)', async () => {
    const server = new StandInServer();
    const p = phone(server, { name: 'worker1' });
    await p.session.start();
    await p.session.signIn();
    await p.session.setPin('284913', false);
    const s = p.session.session()!;
    await outbox.enqueue(s.db, {
      commandId: '01a00000-0000-7000-8000-000000000001',
      type: 'ui.event',
      caseRef: null,
      recordId: null,
      payload: { entityType: 'app', entityId: 'x', event: 'test' },
      capturedAt: new Date().toISOString(),
      clockOffsetMs: 0,
      now: new Date().toISOString(),
    });
    await p.session.lock();
    p.advance(73 * HOUR);
    // Left on the lock screen past the window: the PIN no longer opens it.
    await p.session.unlockWithPin('284913');
    expect(p.session.getState().phase).toBe('expired');
    // After a restart too.
    p.restart();
    await p.session.start();
    expect(p.session.getState().phase).toBe('expired');
    await p.session.unlockWithPin('284913');
    expect(p.session.getState().phase).toBe('expired');
    await p.session.signIn();
    expect(p.session.getState().phase).toBe('locked');
    await p.session.unlockWithPin('284913');
    expect(p.session.getState().phase).toBe('unlocked');
    expect(await outbox.allUnsentCount(p.session.session()!.db)).toBe(1);
  });

  it('refuses sign-out and a user change while work is unsent, then erases (MOB-AUTH-05, -06)', async () => {
    const server = new StandInServer();
    const user = { name: 'worker1' };
    const p = phone(server, user);
    await p.session.start();
    await p.session.signIn();
    await p.session.setPin('284913', false);
    const s = p.session.session()!;
    await outbox.enqueue(s.db, {
      commandId: '01a00000-0000-7000-8000-000000000002',
      type: 'ui.event',
      caseRef: null,
      recordId: null,
      payload: { entityType: 'app', entityId: 'x', event: 'test' },
      capturedAt: new Date().toISOString(),
      clockOffsetMs: 0,
      now: new Date().toISOString(),
    });
    expect(await p.session.signOut()).toEqual({ ok: false, unsent: 1 });
    await p.session.lock();

    p.signInAs('worker2');
    await p.session.signIn();
    expect(p.session.getState().message).toMatch(/Jordan Ellis has 1 item not yet sent/);
    expect(p.session.getState().phase).toBe('locked');

    p.signInAs('worker1');
    await p.session.unlockWithPin('284913');
    await settle(p);
    expect(await outbox.allUnsentCount(p.session.session()!.db)).toBe(0);
    await p.session.lock();

    p.signInAs('worker2');
    await p.session.signIn();
    expect(p.session.getState().phase).toBe('set-pin');
    expect(p.session.getState().account?.displayName).toBe('Riley Moreno');
    expect(p.keyStore.data.has(KEYS.pinRecord)).toBe(false);
    await p.session.setPin('592048', false);
    const cases = await brief.listCases(p.session.session()!.db);
    expect(cases.map((c) => c.data.caseLabel)).toEqual(['Lindqvist family']);

    expect(await p.session.signOut()).toEqual({ ok: true });
    expect(p.session.getState()).toMatchObject({ phase: 'signed-out', erasedReason: 'sign-out' });
  });

  it('crypto-erases after too many wrong PINs (D7 placeholder 10)', async () => {
    const server = new StandInServer();
    const p = phone(server, { name: 'worker1' });
    await p.session.start();
    await p.session.signIn();
    await p.session.setPin('284913', false);
    await p.session.lock();
    for (let i = 0; i < 10; i++) await p.session.unlockWithPin('000000');
    expect(p.session.getState()).toMatchObject({ phase: 'signed-out', erasedReason: 'failed-unlocks' });
  });

  it('erases when CCWIS sets the wipe flag', async () => {
    const server = new StandInServer();
    const p = phone(server, { name: 'worker1' });
    await p.session.start();
    await p.session.signIn();
    await p.session.setPin('284913', false);
    const deviceId = p.keyStore.data.get(KEYS.deviceId)!;
    server.state.devices[deviceId]!.status = 'wipe';
    await p.session.session()!.engine.syncNow('sign-in');
    expect(p.session.getState()).toMatchObject({ phase: 'signed-out', erasedReason: 'wipe' });
  });

  it('keeps syncing behind the lock screen, and closes the store when the window ends (MOB-SYNC-07)', async () => {
    const server = new StandInServer();
    const p = phone(server, { name: 'worker1' });
    await p.session.start();
    await p.session.signIn();
    await p.session.setPin('284913', false);
    await p.session.lock();
    expect(p.session.session()).toBeNull();
    const engine = p.session.backgroundEngine()!;
    await engine.syncNow('background');
    expect(engine.getStatus().reachability).toBe('online');
    p.advance(73 * HOUR);
    p.session.appStateChanged('active');
    await new Promise((r) => setTimeout(r, 0));
    expect(p.session.getState().phase).toBe('expired');
    expect(p.session.backgroundEngine()).toBeNull();
  });

  it('tries again when the Keychain or Keystore does not answer at start, instead of hanging', async () => {
    const server = new StandInServer();
    const p = phone(server, { name: 'worker1' });
    await p.session.start();
    await p.session.signIn();
    await p.session.setPin('284913', false);

    // The OS starts a new process while the secure store is closed (iOS, phone locked).
    const s = p.restart();
    const get = p.keyStore.get;
    p.keyStore.get = async () => {
      throw new Error('errSecInteractionNotAllowed');
    };
    await s.start();
    expect(s.getState()).toMatchObject({ phase: 'starting', message: SECURE_STORAGE_UNAVAILABLE });

    // The worker opens the app once the store answers again.
    p.keyStore.get = get;
    s.appStateChanged('active');
    await new Promise((r) => setTimeout(r, 0));
    expect(s.getState()).toMatchObject({ phase: 'locked', message: null });
    await s.unlockWithPin('284913');
    expect(s.getState().phase).toBe('unlocked');
  });

  it('registers the device at a later unlock when it could not at sign-in (MOB-SEC-03)', async () => {
    const server = new StandInServer();
    let reachable = false;
    let attempts = 0;
    const p = phone(server, { name: 'worker1' }, {
      registration: async (deviceId) => {
        attempts++;
        if (!reachable) throw new TypeError('Network request failed');
        return { deviceId, platform: 'ios', osVersion: '26.5', appVersion: '1.0.0', model: 'Test', mdmId: null, pushToken: null };
      },
    });
    const idle = async () => {
      for (let i = 0; i < 50; i++) await new Promise((r) => setTimeout(r, 0));
    };
    await p.session.start();
    await p.session.signIn();
    expect(await p.session.setPin('284913', false)).toBe(true);
    expect(attempts).toBe(1);
    expect(Object.keys(server.state.devices)).toEqual([]);

    // Back in reach: the next unlock registers it.
    reachable = true;
    await p.session.lock();
    await p.session.unlockWithPin('284913');
    await idle();
    expect(attempts).toBe(2);
    expect(Object.values(server.state.devices).map((d) => d.platform)).toEqual(['ios']);

    // Registered: later unlocks do not send it again.
    await p.session.lock();
    await p.session.unlockWithPin('284913');
    await idle();
    expect(attempts).toBe(2);
    p.session.backgroundEngine()?.stop();
  });

  it('asks for a sign-in only when the token is refused, not when the refresh gets no answer', async () => {
    const server = new StandInServer();
    const p = phone(server, { name: 'worker1' });
    await p.session.start();
    await p.session.signIn();
    await p.session.setPin('284913', false);
    // A new process: the access token was in memory only, so the first request refreshes it.
    const s = p.restart();
    await s.start();
    await s.unlockWithPin('284913');
    const fetch = server.fetch;
    const swap = (f: typeof fetch) => Object.assign(server, { fetch: f });
    // CCWIS answers, but the connection drops on the way to the identity provider.
    swap(async (input, init) => {
      if (String(input).includes('/openid-connect/token')) throw new TypeError('Network request failed');
      return fetch(input, init);
    });
    const engine = s.backgroundEngine()!;
    await engine.syncNow('manual');
    expect(s.getState().needsSignIn).toBe(false);
    expect(engine.getStatus()).toMatchObject({ reachability: 'offline', blocked: null });

    swap(fetch);
    await engine.syncNow('manual');
    expect(engine.getStatus()).toMatchObject({ reachability: 'online', blocked: null });
    expect(s.getState().needsSignIn).toBe(false);
    engine.stop();
  });
});
