import { randomBytes } from 'node:crypto';
import { createDatabase, type SqlDriver } from '../../src/core/db/driver';
import { migrate } from '../../src/core/db/schema';
import { createSqlJsDriver } from '../../src/core/db/testing/sqljs-driver';
import { nodeCrypto } from '../../src/core/security/node-crypto';
import {
  allHandlers,
  allMigrations,
  featureUnsent,
  fileStep,
  onFeaturesLocked,
  onFeaturesPulled,
  onFeaturesUnlocked,
  pushToken,
  serviceHooks,
} from '../../src/features/registry';
import { setAlertsDevice, type AlertsDevice } from '../../src/features/notifications';
import { LocationSink, setSafetyDevice, type Position, type SafetyDevice } from '../../src/features/safety';
import { SessionController, type SessionDeps, type UnlockedSession } from '../../src/runtime/session';
import { memoryFiles, memoryKeyStore } from '../phone';
import { httpOidc, type Credentials } from './http-oidc';
import type { LiveServer } from './live-server';

/**
 * A simulated phone wired exactly as the app wires itself (src/runtime/app-session.ts): the real
 * SessionController, every feature through the registry (handlers, hooks, file step, unsent files,
 * after-pull and lock/unlock hooks), the media feature's online document calls, and a sign-in that
 * goes through the provider's page. Everything travels over real HTTP to a fake CCWIS server
 * process. Only the native pieces are stand-ins: the SQLCipher store (sql.js, refusing a wrong key),
 * SecureStore (memory), the vault's files (memory), and the OS parts of safety and alerts, which
 * record what the app asked for.
 */
export const DEV_PASSWORD = 'field-demo';

export interface DeviceRecord {
  dialled: string[];
  opened: string[];
  reminders: { at: number; checkId: string; id: string }[];
  cancelled: string[];
  trackingFor: string | null;
  lastKnown: Position | null;
  fresh: Position | null;
  navigated: string[];
  pushToken: string | null;
}

export interface LivePhone {
  session: SessionController;
  /** The phone's own network: airplane mode, or uploads cut off part way. */
  net: { offline: boolean; failUploads: number };
  creds: Credentials;
  oidc: ReturnType<typeof httpOidc>;
  keyStore: ReturnType<typeof memoryKeyStore>;
  device: DeviceRecord;
  /** The open store (unlocked or locked with background sync). Throws when closed. */
  open(): UnlockedSession;
  /** A new app process on the same storage, as after the OS ended the app. */
  restart(): SessionController;
  /** Moves the device clock (the server's stays). */
  advance(ms: number): void;
  /** Makes this phone the one the module-level feature bindings (media, safety, alerts) point at. */
  activate(): Promise<void>;
  /** Fires the timers the app set (sync debounce, retry, interval, inactivity check). */
  fireTimers(): number;
  /** Delivers a push the OS received while the app ran (opened by the worker). */
  openNotification(data: Record<string, unknown>): void;
  /** The OS gave the app a new push token. */
  rotatePushToken(token: string): void;
  /** First use: sign in through the provider's page and choose a PIN; waits for the first sync. */
  firstUse(pin?: string): Promise<UnlockedSession>;
}

let current: LivePhone | null = null;
const openedListeners = new Set<(data: Record<string, unknown>) => void>();
const tokenListeners = new Set<() => void>();

// One alerts device for the test file: the feature registers its listeners once per process.
const alerts: AlertsDevice = {
  configure: async () => undefined,
  pushToken: async () => current?.device.pushToken ?? null,
  onOpened: (l) => {
    openedListeners.add(l);
    return () => openedListeners.delete(l);
  },
  onTokenChanged: (l) => {
    tokenListeners.add(l);
    return () => tokenListeners.delete(l);
  },
  reRegister: async () => (current ? current.session.reRegisterDevice() : false),
  session: () => current?.session.backgroundSession() ?? null,
  navigate: (href) => void current?.device.navigated.push(href),
};

export function livePhone(server: LiveServer, opts: { username?: string; platform?: 'ios' | 'android'; appVersion?: string } = {}): LivePhone {
  const creds: Credentials = { username: opts.username ?? 'worker1', password: DEV_PASSWORD };
  const oidc = httpOidc(`${server.origin}/realms/ccwis`, () => creds);
  const keyStore = memoryKeyStore();
  const files = memoryFiles();
  let stored: { key: string; driver: SqlDriver } | null = null;
  let skew = 0;
  const timers: { fn: () => void; ms: number }[] = [];
  const device: DeviceRecord = {
    dialled: [],
    opened: [],
    reminders: [],
    cancelled: [],
    trackingFor: null,
    lastKnown: null,
    fresh: null,
    navigated: [],
    pushToken: `fcm-${randomBytes(8).toString('hex')}`,
  };

  const net = { offline: false, failUploads: 0 };
  const phoneFetch: typeof fetch = (input, init) => {
    if (net.offline) return Promise.reject(new TypeError('Network request failed'));
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (net.failUploads > 0 && init?.method === 'PUT' && url.includes('/__upload/')) {
      net.failUploads -= 1;
      return Promise.reject(new TypeError('Network request failed'));
    }
    return fetch(input, init);
  };
  const deps: SessionDeps = {
    keyStore,
    crypto: nodeCrypto,
    async openDatabase(dataKey) {
      const key = Buffer.from(dataKey).toString('hex');
      // SQLCipher refuses a wrong key with this message.
      if (stored && stored.key !== key) throw new Error('file is not a database');
      if (!stored) {
        const d = await createSqlJsDriver();
        stored = { key, driver: { ...d, close: async () => {} } };
      }
      // One connection to the stored file: like expo-sqlite, a closed connection refuses statements,
      // while the file (and its data) stays for the next open.
      const file = stored.driver;
      let closed = false;
      const live = <T>(f: () => Promise<T>) => (closed ? Promise.reject(new Error('Access to closed resource')) : f());
      const connection: SqlDriver = {
        exec: (sql) => live(() => file.exec(sql)),
        run: (sql, params) => live(() => file.run(sql, params)),
        all: (sql, params) => live(() => file.all(sql, params)),
        close: async () => {
          closed = true;
        },
      };
      const db = createDatabase(connection);
      await migrate(db, allMigrations());
      return db;
    },
    async deleteDatabase() {
      stored = null;
    },
    files,
    oidc,
    fetch: phoneFetch,
    apiBaseUrl: `${server.origin}/api/v1`,
    appVersion: opts.appVersion ?? '1.0.0',
    handlers: allHandlers,
    hooks: serviceHooks,
    fileStep,
    registration: async (deviceId) => ({
      deviceId,
      platform: opts.platform ?? 'android',
      osVersion: '16',
      appVersion: opts.appVersion ?? '1.0.0',
      model: 'E2E Phone',
      mdmId: null,
      pushToken: await pushToken(),
      posture: { passcodeSet: true, rooted: false, attestation: null },
    }),
    extraUnsent: featureUnsent,
    onPulled: onFeaturesPulled,
    onUnlocked: (s) => onFeaturesUnlocked(s),
    onLocked: () => onFeaturesLocked(),
    deviceNow: () => Date.now() + skew,
    setTimer: (fn, ms) => {
      const t = { fn, ms };
      timers.push(t);
      return t;
    },
    clearTimer: (h) => {
      const i = timers.indexOf(h as (typeof timers)[number]);
      if (i >= 0) timers.splice(i, 1);
    },
  };

  const safety: SafetyDevice = {
    reminders: {
      schedule: async (at, checkId) => {
        const id = `reminder-${device.reminders.length + 1}`;
        device.reminders.push({ at, checkId, id });
        return id;
      },
      cancel: async (id) => void device.cancelled.push(id),
      cancelAll: async () => void device.cancelled.push('*'),
    },
    tracker: {
      start: async (id) => {
        device.trackingFor = id;
        return true;
      },
      stop: async () => {
        device.trackingFor = null;
      },
      isRunning: async () => device.trackingFor !== null,
    },
    locator: { lastKnown: async () => device.lastKnown, current: async () => device.fresh },
    launcher: {
      dial: async (n) => {
        device.dialled.push(n);
        return true;
      },
      open: async (url) => {
        device.opened.push(url);
        return true;
      },
    },
    platform: opts.platform ?? 'android',
    sink: new LocationSink(() => ph.session.backgroundSession()?.ctx ?? null),
    storeOpen: () => ph.session.backgroundSession() !== null,
  };

  const ph: LivePhone = {
    session: new SessionController(deps),
    net,
    creds,
    oidc,
    keyStore,
    device,
    open() {
      const s = ph.session.backgroundSession();
      if (!s) throw new Error('store is closed');
      return s;
    },
    restart() {
      ph.session.backgroundSession()?.engine.stop();
      timers.length = 0;
      ph.session = new SessionController(deps);
      return ph.session;
    },
    advance(ms) {
      skew += ms;
    },
    async activate() {
      current = ph;
      setSafetyDevice(safety);
      setAlertsDevice(alerts);
      const s = ph.session.backgroundSession();
      if (s) await onFeaturesUnlocked(s);
    },
    fireTimers() {
      const due = timers.splice(0, timers.length);
      for (const t of due) t.fn();
      return due.length;
    },
    openNotification(data) {
      for (const l of openedListeners) l(data);
    },
    rotatePushToken(token) {
      device.pushToken = token;
      for (const l of tokenListeners) l();
    },
    async firstUse(pin = '284913') {
      await ph.session.start();
      await ph.session.signIn();
      if (ph.session.getState().phase !== 'set-pin') throw new Error(`sign-in failed: ${ph.session.getState().message}`);
      await ph.session.setPin(pin, false);
      const s = ph.open();
      await s.engine.syncNow('sign-in');
      return s;
    },
  };
  current = ph;
  setSafetyDevice(safety);
  setAlertsDevice(alerts);
  return ph;
}

/** Waits for whatever the app started in the background (a sync, a re-registration) to settle. */
export async function settle(ms = 50): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}
