import { FakeServer } from '../fake-server/src/server';
import { createDatabase, type SqlDriver } from '../src/core/db/driver';
import { migrate } from '../src/core/db/schema';
import { createSqlJsDriver } from '../src/core/db/testing/sqljs-driver';
import * as brief from '../src/core/db/repos/briefcase';
import * as outbox from '../src/core/db/repos/outbox';
import { KEYS, type SecureKeyStore } from '../src/core/security/keys';
import { nodeCrypto } from '../src/core/security/node-crypto';
import type { FileStore } from '../src/core/security/vault';
import { allHandlers, allMigrations, serviceHooks } from '../src/features/registry';
import { SessionController, type OidcClient, type SessionDeps } from '../src/runtime/session';
import { ORIGIN } from './device';

const HOUR = 3_600_000;

function memoryKeyStore(): SecureKeyStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get: async (k) => data.get(k) ?? null,
    set: async (k, v) => void data.set(k, v),
    delete: async (k) => void data.delete(k),
  };
}

function memoryFiles(): FileStore {
  const m = new Map<string, Uint8Array>();
  return {
    write: async (p, b) => void m.set(p, b),
    read: async (p) => m.get(p)!,
    remove: async (p) => void m.delete(p),
    removeAll: async () => m.clear(),
    exists: async (p) => m.has(p),
  };
}

/** One "phone": a store that survives lock/unlock (like the SQLCipher file) and refuses a wrong key. */
function phone(server: FakeServer, user: { name: string }) {
  let stored: { key: string; driver: SqlDriver } | null = null;
  let deviceTime = Date.now();
  const oidc: OidcClient = {
    async signIn() {
      const t = server.signIn(user.name, ORIGIN);
      return { ok: true, tokens: { accessToken: t.access_token, refreshToken: t.refresh_token, expiresAt: null } };
    },
    async refresh(rt) {
      const res = await server.fetch(`${ORIGIN}/realms/ccwis/protocol/openid-connect/token`, {
        method: 'POST',
        body: new URLSearchParams({ grant_type: 'refresh_token', client_id: 'ccwis-mobile', refresh_token: rt }).toString(),
      });
      if (!res.ok) return null;
      const t = (await res.json()) as { access_token: string; refresh_token: string };
      return { accessToken: t.access_token, refreshToken: t.refresh_token, expiresAt: null };
    },
    async revoke() {},
  };
  const keyStore = memoryKeyStore();
  const timers: (() => void)[] = [];
  const deps: SessionDeps = {
    keyStore,
    crypto: nodeCrypto,
    async openDatabase(dataKey) {
      const key = Buffer.from(dataKey).toString('hex');
      if (stored && stored.key !== key) throw new Error('file is not a database');
      if (!stored) {
        const d = await createSqlJsDriver();
        stored = { key, driver: { ...d, close: async () => {} } };
      }
      const db = createDatabase(stored.driver);
      await migrate(db, allMigrations());
      return db;
    },
    async deleteDatabase() {
      stored = null;
    },
    files: memoryFiles(),
    oidc,
    fetch: server.fetch as typeof fetch,
    apiBaseUrl: `${ORIGIN}/api/v1`,
    appVersion: '1.0.0',
    handlers: allHandlers,
    hooks: serviceHooks,
    registration: async (deviceId) => ({ deviceId, platform: 'android', osVersion: '15', appVersion: '1.0.0', model: 'Test', mdmId: null, pushToken: null }),
    deviceNow: () => deviceTime,
    setTimer: (fn) => {
      timers.push(fn);
      return fn;
    },
    clearTimer: () => {},
  };
  const session = new SessionController(deps);
  return {
    session,
    keyStore,
    advance: (ms: number) => {
      deviceTime += ms;
    },
    signInAs: (name: string) => {
      user.name = name;
    },
  };
}

async function settle(p: ReturnType<typeof phone>) {
  await p.session.backgroundEngine()?.syncNow('manual');
}

describe('session: sign-in, PIN, lock and erase (MOB-AUTH-01..06)', () => {
  it('first use: online sign-in, PIN, briefcase download and device registration', async () => {
    const server = new FakeServer();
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

  it('locks and unlocks offline with the PIN; sync then refreshes the token', async () => {
    const server = new FakeServer();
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
    const server = new FakeServer();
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
    const server = new FakeServer();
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
    const server = new FakeServer();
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
    const server = new FakeServer();
    const p = phone(server, { name: 'worker1' });
    await p.session.start();
    await p.session.signIn();
    await p.session.setPin('284913', false);
    await p.session.lock();
    for (let i = 0; i < 10; i++) await p.session.unlockWithPin('000000');
    expect(p.session.getState()).toMatchObject({ phase: 'signed-out', erasedReason: 'failed-unlocks' });
  });

  it('erases when CCWIS sets the wipe flag', async () => {
    const server = new FakeServer();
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
    const server = new FakeServer();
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
});
