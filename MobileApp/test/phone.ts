import { StandInServer } from './stand-in-ccwis/src/server';
import { createDatabase, type SqlDriver } from '../src/core/db/driver';
import { migrate } from '../src/core/db/schema';
import { createSqlJsDriver } from '../src/core/db/testing/sqljs-driver';
import type { SecureKeyStore } from '../src/core/security/keys';
import { nodeCrypto } from '../src/core/security/node-crypto';
import type { FileStore } from '../src/core/security/vault';
import { allHandlers, allMigrations, serviceHooks } from '../src/features/registry';
import { SessionController, type OidcClient, type SessionDeps } from '../src/runtime/session';
import { ORIGIN } from './device';

/**
 * A simulated phone for session and screen tests: in-memory keystore and files, a sql.js store that
 * survives lock and unlock (like the SQLCipher file) and refuses a wrong key, and a test identity
 * provider that signs in as `user.name` on the stand-in CCWIS. Timers are collected, never fired.
 */
export function memoryKeyStore(): SecureKeyStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get: async (k) => data.get(k) ?? null,
    set: async (k, v) => void data.set(k, v),
    delete: async (k) => void data.delete(k),
  };
}

export function memoryFiles(): FileStore {
  const m = new Map<string, Uint8Array>();
  return {
    write: async (p, b) => void m.set(p, b),
    read: async (p) => m.get(p)!,
    remove: async (p) => void m.delete(p),
    removeAll: async () => m.clear(),
    exists: async (p) => m.has(p),
  };
}

/** `extra` adds or replaces session dependencies, e.g. the feature hooks the app wires in src/runtime/app-session.ts. */
export function phone(server: StandInServer, user: { name: string }, extra: Partial<SessionDeps> = {}) {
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
    ...extra,
  };
  const ph = {
    session: new SessionController(deps),
    /** A new app process on the same device storage (the old controller is dropped). */
    restart() {
      ph.session = new SessionController(deps);
      return ph.session;
    },
    keyStore,
    advance: (ms: number) => {
      deviceTime += ms;
    },
    signInAs: (name: string) => {
      user.name = name;
    },
  };
  return ph;
}

