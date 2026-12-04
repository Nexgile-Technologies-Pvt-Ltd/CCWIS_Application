import { MobileApi, TransportError } from '@/core/api/client';
import { DEFAULT_SETTINGS, type BootstrapResponse, type DeviceRegistration, type MobileSettings } from '@/core/api/types';
import type { Database } from '@/core/db/driver';
import * as meta from '@/core/db/repos/meta';
import * as outbox from '@/core/db/repos/outbox';
import type { CryptoProvider } from '@/core/security/crypto';
import { KEYS, KeyManager, validPin, type SecureKeyStore, type UnlockResult } from '@/core/security/keys';
import { Vault, type FileStore } from '@/core/security/vault';
import { SyncEngine, type FileStep } from '@/core/sync/engine';
import type { HandlerRegistry } from '@/core/sync/handlers';
import { applyBootstrap, refreshBriefcase } from '@/core/sync/pull';
import { uuidv7 } from '@/core/util/ids';
import { createClock, type Clock } from '@/core/util/time';
import type { ServiceContext, ServiceHooks } from '@/services/context';

/**
 * The worker's session (MOB-AUTH-01..06, MOB-SEC-01..03; Project Documentation §8.1 and §10.2).
 *
 * - First use: online sign-in (OIDC + PKCE in the system browser), then the worker sets an app PIN
 *   and may allow biometrics. A random data key opens the SQLCipher store and the file vault.
 * - Later: unlock offline with biometrics or the PIN; unlocking never calls CCWIS.
 * - The offline window (72 h proposed, D6) runs from the last online sign-in or token refresh; after
 *   it the store stays locked until an online sign-in. Unsynced work is kept, never purged by time.
 * - Locks after inactivity and after time in the background (values from mobile.settings). A lock
 *   hides everything behind the unlock screen; the store stays open in memory only so the outbox
 *   keeps syncing in the background (MOB-SYNC-07). It closes, and the key leaves memory, when the
 *   offline window ends, on sign-out or erase, and when the OS ends the app.
 * - Sign-out and a user change crypto-erase, and are refused while work is unsent.
 * - CCWIS's wipe flag and too many failed unlocks crypto-erase at once.
 *
 * Plain TypeScript with injected platform pieces, so it runs in Node tests against the stand-in CCWIS.
 */
export type SessionPhase =
  | 'starting'
  /** No account on this device: online sign-in. */
  | 'signed-out'
  /** Signed in online for the first time: choose a PIN. */
  | 'set-pin'
  /** Account on the device: unlock with biometrics or PIN. */
  | 'locked'
  /** The offline window ended: connect and sign in, then unlock (Project Documentation §8.1 "Locked"). */
  | 'expired'
  | 'unlocked';

export interface Account {
  userId: string;
  displayName: string;
  agencyName: string;
}

export interface SessionState {
  phase: SessionPhase;
  account: Account | null;
  biometricEnabled: boolean;
  attemptsLeft: number | null;
  /** The message to show on the current screen (wrong PIN, sign-in failure...). */
  message: string | null;
  busy: boolean;
  /** Unlocked, but CCWIS needs a new online sign-in before the queue can send (401 after refresh). */
  needsSignIn: boolean;
  offlineWindowEnd: number | null;
  /** Set once after a crypto-erase, so the sign-in screen can say why. */
  erasedReason: 'wipe' | 'failed-unlocks' | 'sign-out' | 'user-change' | null;
  /** CCWIS revoked this device: the sign-in screen says so; the encrypted work stays on the device. */
  deviceRevoked: boolean;
}

export interface OidcTokens {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number | null;
}

export type OidcSignInResult = { ok: true; tokens: OidcTokens } | { ok: false; cancelled: boolean; message: string };

export interface OidcClient {
  signIn(): Promise<OidcSignInResult>;
  refresh(refreshToken: string): Promise<OidcTokens | null>;
  revoke(token: string): Promise<void>;
}

export interface SessionDeps {
  keyStore: SecureKeyStore;
  crypto: CryptoProvider;
  openDatabase(dataKey: Uint8Array): Promise<Database>;
  deleteDatabase(): Promise<void>;
  files: FileStore;
  oidc: OidcClient;
  fetch: typeof fetch;
  apiBaseUrl: string;
  appVersion: string;
  handlers(): HandlerRegistry;
  hooks?: () => ServiceHooks;
  fileStep?: () => FileStep | undefined;
  registration(deviceId: string): Promise<DeviceRegistration>;
  /** Unsent work outside the outbox (for example a file upload in progress), counted for sign-out (MOB-AUTH-05, -06). */
  extraUnsent?: (db: Database) => Promise<number>;
  /** After each pull from CCWIS (feature clean-up, MOB-BRF-05). */
  onPulled?: (db: Database) => Promise<void>;
  deviceNow?: () => number;
  /** Timers for the engine and the inactivity check (tests pass manual timers). */
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (h: unknown) => void;
  /** Called after unlock, with everything a screen needs (hooks for features: push, background tasks). */
  onUnlocked?: (s: UnlockedSession) => void | Promise<void>;
  onLocked?: () => void;
}

export interface UnlockedSession {
  db: Database;
  api: MobileApi;
  engine: SyncEngine;
  clock: Clock;
  vault: Vault;
  ctx: ServiceContext;
  settings: MobileSettings;
  account: Account;
}

const HOUR = 3_600_000;

const initial: SessionState = {
  phase: 'starting',
  account: null,
  biometricEnabled: false,
  attemptsLeft: null,
  message: null,
  busy: false,
  needsSignIn: false,
  offlineWindowEnd: null,
  erasedReason: null,
  deviceRevoked: false,
};

/** Sign-in refused because CCWIS does not let this device in (revoked, or still flagged for wipe). */
export const DEVICE_NOT_ALLOWED = 'This device is not allowed to use CCWIS. Contact the service desk.';

/** The Keychain or Keystore did not answer when the app started. */
export const SECURE_STORAGE_UNAVAILABLE =
  "CCWIS Field could not open this device's secure storage. Try again. If it keeps happening, restart the device or contact the service desk.";

export class SessionController {
  private state: SessionState = initial;
  private readonly listeners = new Set<(s: SessionState) => void>();
  private readonly keys: KeyManager;
  private readonly clock: Clock;
  private open: UnlockedSession | null = null;
  private dataKey: Uint8Array | null = null;
  private accessToken: string | null = null;
  /** Held in memory between the first sign-in and the PIN (then sealed with the data key). */
  private pendingTokens: OidcTokens | null = null;
  private pendingBootstrap: BootstrapResponse | null = null;
  private lastActivity = 0;
  private backgroundedAt: number | null = null;
  private starting = false;
  private inactivityTimer: unknown = null;
  private refreshing: Promise<boolean> | null = null;

  constructor(private readonly deps: SessionDeps) {
    this.keys = new KeyManager(deps.keyStore, deps.crypto, () => this.maxFailed());
    this.clock = createClock(deps.deviceNow ?? (() => Date.now()));
  }

  // ----- state ----------------------------------------------------------------------------------------

  getState(): SessionState {
    return this.state;
  }

  subscribe(l: (s: SessionState) => void): () => void {
    this.listeners.add(l);
    l(this.state);
    return () => this.listeners.delete(l);
  }

  private set(patch: Partial<SessionState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l(this.state);
  }

  /** The unlocked session for screens, or null while the app is locked. */
  session(): UnlockedSession | null {
    return this.state.phase === 'unlocked' ? this.open : null;
  }

  /** The sync engine while the store is open, also behind the lock screen (OS background tasks, MOB-SYNC-07). */
  backgroundEngine(): SyncEngine | null {
    return this.open?.engine ?? null;
  }

  /**
   * The open store for background work only (sync, location points during a field activity), also
   * behind the lock screen. Null once the store is closed: offline window ended, sign-out, erase, or
   * the OS ended the app (then background work waits for the next unlock). Never use it for screens.
   */
  backgroundSession(): UnlockedSession | null {
    return this.open;
  }

  private maxFailed(): number {
    // Placeholder until State security sets D7.
    return 10;
  }

  private now(): number {
    return this.clock.deviceNow();
  }

  // ----- start ----------------------------------------------------------------------------------------

  async start(): Promise<void> {
    // Once per process: a remount of the UI (or a second provider) must not lock an open session.
    if (this.state.phase !== 'starting' || this.starting) return;
    this.starting = true;
    try {
      const account = await this.readAccount();
      if (!account || !(await this.keys.hasKey())) {
        this.set({ phase: 'signed-out', account: null, message: null });
        return;
      }
      await this.toLocked(account);
    } catch {
      // The Keychain or Keystore did not answer. iOS keeps it closed while the phone is locked, and the
      // OS can start the app then for background sync. Stay in 'starting' and try again when the app
      // comes to the foreground or the worker taps Try again; the message replaces the splash screen.
      this.set({ message: SECURE_STORAGE_UNAVAILABLE });
    } finally {
      this.starting = false;
    }
  }

  private async toLocked(account: Account, message: string | null = null): Promise<void> {
    const end = Number((await this.deps.keyStore.get(KEYS.offlineWindowEnd)) ?? '0');
    const revoked = (await this.deps.keyStore.get(KEYS.deviceRevoked)) === '1';
    // A revoked device needs an online sign-in that CCWIS accepts, like the end of the offline window.
    const expired = revoked || !end || this.now() > end;
    if (expired) await this.closeStore();
    this.set({
      phase: expired ? 'expired' : 'locked',
      deviceRevoked: revoked,
      account,
      biometricEnabled: await this.keys.biometricEnabled(),
      attemptsLeft: await this.keys.attemptsLeft(),
      offlineWindowEnd: end || null,
      message,
      busy: false,
    });
  }

  private async readAccount(): Promise<Account | null> {
    const raw = await this.deps.keyStore.get(KEYS.account);
    return raw ? (JSON.parse(raw) as Account) : null;
  }

  // ----- online sign-in (MOB-AUTH-01, -04, -06) -------------------------------------------------------

  /** Opens the identity provider in the system browser; then sets the PIN, unlocks or renews the window. */
  async signIn(): Promise<void> {
    if (this.state.busy) return;
    this.set({ busy: true, message: null });
    const r = await this.deps.oidc.signIn().catch((e: unknown) => ({ ok: false as const, cancelled: false, message: String(e) }));
    if (!r.ok) {
      this.set({ busy: false, message: r.cancelled ? null : 'Sign-in did not finish. Check the connection and try again.' });
      return;
    }
    let boot: BootstrapResponse;
    try {
      boot = await (await this.tempApi(r.tokens.accessToken)).bootstrap();
    } catch (e) {
      const forbidden = e instanceof TransportError && e.status === 403;
      this.set({
        busy: false,
        message: forbidden ? 'Your account does not have access to the mobile app. Ask your supervisor.' : 'CCWIS did not answer. Try again when connected.',
      });
      return;
    }
    const account: Account = { userId: boot.session.userId, displayName: boot.session.displayName, agencyName: boot.session.agencyName };
    const existing = await this.readAccount();
    const hasKey = await this.keys.hasKey();

    // CCWIS's flag for this device (API contract §5; Project Documentation §8.7): on wipe, crypto-erase
    // at once; revoked (or still flagged), no sign-in. A revoked device keeps its encrypted work.
    if (boot.device.status !== 'active') {
      await this.deps.oidc.revoke(r.tokens.refreshToken ?? r.tokens.accessToken).catch(() => undefined);
      if (boot.device.status === 'wipe' && (hasKey || existing)) await this.eraseAll('wipe');
      this.set({ busy: false, message: DEVICE_NOT_ALLOWED });
      return;
    }
    if (this.state.deviceRevoked || (await this.deps.keyStore.get(KEYS.deviceRevoked))) {
      // The agency let this device in again.
      await this.deps.keyStore.delete(KEYS.deviceRevoked);
      this.set({ deviceRevoked: false });
    }

    if (existing && hasKey && existing.userId !== account.userId) {
      // A shared device changes user only after the previous user's work is sent (MOB-AUTH-06).
      const unsent = this.open ? await this.countUnsent(this.open.db) : Number((await this.deps.keyStore.get(KEYS.unsentCount)) ?? '0');
      if (unsent > 0) {
        await this.deps.oidc.revoke(r.tokens.refreshToken ?? r.tokens.accessToken).catch(() => undefined);
        this.set({
          busy: false,
          message: `${existing.displayName} has ${unsent} item${unsent === 1 ? '' : 's'} not yet sent to CCWIS. They must sign in and sync before someone else can use this device.`,
        });
        return;
      }
      await this.eraseAll('user-change');
    }

    if (existing && hasKey && existing.userId === account.userId) {
      // The same worker: renew the offline window and keep the tokens for after unlock.
      await this.renewWindow(boot.settings);
      this.pendingTokens = r.tokens;
      this.pendingBootstrap = boot;
      if (this.open && this.state.phase === 'unlocked') {
        await this.adoptTokens(r.tokens);
        this.pendingTokens = null;
        this.pendingBootstrap = null;
        this.set({ needsSignIn: false, busy: false });
        this.open.engine.trigger('sign-in');
        return;
      }
      await this.toLocked(account, 'Signed in. Unlock to continue.');
      return;
    }

    this.pendingTokens = r.tokens;
    this.pendingBootstrap = boot;
    this.set({ phase: 'set-pin', account, busy: false, message: null, erasedReason: null });
  }

  /** First use: the worker's PIN (and biometric choice) protect a new data key (MOB-AUTH-02). */
  async setPin(pin: string, biometric: boolean): Promise<boolean> {
    if (this.state.phase !== 'set-pin' || !this.pendingTokens || !this.pendingBootstrap) return false;
    if (!validPin(pin)) {
      this.set({ message: 'Choose 6 digits that are not all the same or in a simple sequence.' });
      return false;
    }
    this.set({ busy: true, message: null });
    const boot = this.pendingBootstrap;
    const account: Account = { userId: boot.session.userId, displayName: boot.session.displayName, agencyName: boot.session.agencyName };
    const dataKey = this.keys.newDataKey();
    await this.deps.deleteDatabase();
    await this.deps.files.removeAll();
    await this.keys.protect(dataKey, pin, biometric);
    this.set({ biometricEnabled: biometric });
    await this.deps.keyStore.set(KEYS.account, JSON.stringify(account));
    await this.deps.keyStore.set(KEYS.unsentCount, '0');
    await this.renewWindow(boot.settings);
    await this.openStore(dataKey, account, { firstSync: true });
    return true;
  }

  /**
   * Registers this device with CCWIS again (API contract §10), for example after the OS rotates the
   * push token. Needs the store open (it may run behind the lock screen). Returns false when offline.
   */
  async reRegisterDevice(): Promise<boolean> {
    return this.registerDevice();
  }

  /** At unlock: a device that could not register at sign-in (offline) tries again. */
  private async registerIfNeeded(): Promise<void> {
    const open = this.open;
    if (!open) return;
    const done = await meta.getMeta(open.db, 'device_registered_at').catch(() => 'unknown');
    if (!done) await this.registerDevice();
  }

  /**
   * POST /mobile/devices. CCWIS can stop or erase only a device it knows (MOB-SEC-03), so success is
   * remembered in the store, and a device that is not registered yet tries again at each unlock. The
   * registration carries the number of items still waiting to reach CCWIS, which supervisors see on
   * the device list (C12); the count sent is remembered too.
   */
  private async registerDevice(): Promise<boolean> {
    const open = this.open;
    if (!open) return false;
    try {
      const pendingCount = await this.pendingWork(open.db);
      await open.api.registerDevice({ ...(await this.deps.registration(open.ctx.deviceId)), pendingCount });
      await meta.setMeta(open.db, 'device_registered_at', new Date(this.clock.now()).toISOString());
      await meta.setMeta(open.db, 'device_pending_sent', String(pendingCount));
      return true;
    } catch {
      return false;
    }
  }

  /**
   * At the end of each sync cycle that reached CCWIS (SyncEngine `register`): a registered device
   * registers again when the number of items waiting has changed since the count CCWIS last
   * received, so the device list stays current. Unchanged, nothing is built or sent (each
   * registration is an audit entry in CCWIS). A device not registered yet tries at its next unlock.
   */
  private async reportPending(): Promise<void> {
    const open = this.open;
    if (!open || !(await meta.getMeta(open.db, 'device_registered_at'))) return;
    const pending = await this.pendingWork(open.db);
    if ((await meta.getMeta(open.db, 'device_pending_sent')) === String(pending)) return;
    await this.registerDevice();
  }

  /** Items still waiting to reach CCWIS: the outbox's work (not audit events) and files still uploading. */
  private async pendingWork(db: Database): Promise<number> {
    const extra = this.deps.extraUnsent ? await this.deps.extraUnsent(db).catch(() => 0) : 0;
    return (await outbox.counts(db)).unsent + extra;
  }

  /** Settings: allow or stop biometric unlock (MOB-AUTH-02). The PIN always works. */
  async setBiometric(on: boolean): Promise<void> {
    if (this.state.phase !== 'unlocked' || !this.dataKey) return;
    if (on) await this.keys.enableBiometric(this.dataKey);
    else await this.keys.disableBiometric();
    this.set({ biometricEnabled: await this.keys.biometricEnabled() });
  }

  // ----- unlock (MOB-AUTH-02) --------------------------------------------------------------------------

  async unlockWithPin(pin: string): Promise<void> {
    if (this.state.phase !== 'locked' || this.state.busy) return;
    if (await this.expiredWhileLocked()) return;
    this.set({ busy: true, message: null });
    await this.afterUnlock(await this.keys.unlockWithPin(pin));
  }

  async unlockWithBiometric(prompt: string): Promise<void> {
    if (this.state.phase !== 'locked' || this.state.busy || !this.state.biometricEnabled) return;
    if (await this.expiredWhileLocked()) return;
    this.set({ busy: true, message: null });
    await this.afterUnlock(await this.keys.unlockWithBiometric(prompt));
  }

  /** The offline window can end while the lock screen is up: then only an online sign-in opens the app (MOB-AUTH-04). */
  private async expiredWhileLocked(): Promise<boolean> {
    const account = this.state.account;
    if (!account || !this.windowEnded()) return false;
    await this.toLocked(account);
    return true;
  }

  private async afterUnlock(r: UnlockResult): Promise<void> {
    const account = this.state.account;
    if (r.ok && account) {
      if (this.open && this.dataKey && sameBytes(this.dataKey, r.dataKey)) {
        // The store stayed open behind the lock screen (background sync): show it again.
        this.lastActivity = this.now();
        this.scheduleInactivityCheck();
        this.set({ phase: 'unlocked', busy: false, message: null, attemptsLeft: null });
        this.open.engine.setForeground(true);
        void this.registerIfNeeded();
        return;
      }
      await this.closeStore();
      await this.openStore(r.dataKey, account, { firstSync: false });
      return;
    }
    if (!r.ok && r.reason === 'erased') {
      await this.eraseAll('failed-unlocks');
      return;
    }
    if (!r.ok && r.reason === 'wrong-pin')
      this.set({
        busy: false,
        attemptsLeft: r.attemptsLeft,
        message: `That PIN is not right. ${r.attemptsLeft} attempt${r.attemptsLeft === 1 ? '' : 's'} left before this device erases its CCWIS data.`,
      });
    else if (!r.ok && r.reason === 'no-key') {
      this.set({ busy: false, phase: 'signed-out', account: null });
    } else if (!r.ok && (r.reason === 'cancelled' || r.reason === 'unavailable')) {
      // Biometrics changed or were cancelled: the PIN still works (Spec, tech §8.3).
      this.set({ busy: false, message: 'Use your PIN to unlock.' });
    }
  }

  private async openStore(dataKey: Uint8Array, account: Account, opts: { firstSync: boolean }): Promise<void> {
    let db: Database;
    try {
      db = await this.deps.openDatabase(dataKey);
    } catch (e) {
      this.set({ busy: false, message: e instanceof Error ? e.message : 'The local store could not be opened.' });
      return;
    }
    this.dataKey = dataKey;
    const deviceId = await this.deviceId();
    const refresh = async () => this.refreshAccess();
    const api = new MobileApi({
      baseUrl: this.deps.apiBaseUrl,
      fetch: this.deps.fetch,
      accessToken: () => this.accessToken,
      refresh,
      deviceId: () => deviceId,
      newCorrelationId: () => uuidv7(this.deps.crypto.randomBytes),
      timeoutMs: () => (this.open?.settings.requestTimeoutSeconds ?? DEFAULT_SETTINGS.requestTimeoutSeconds) * 1000,
    });
    const engine = new SyncEngine({
      db,
      api,
      clock: this.clock,
      handlers: this.deps.handlers(),
      appVersion: this.deps.appVersion,
      ...(this.deps.fileStep?.() ? { files: this.deps.fileStep()! } : {}),
      onWipe: async () => {
        await this.eraseAll('wipe');
      },
      onRevoked: () => void this.deviceRevoked(),
      onAuthRequired: () => this.set({ needsSignIn: true }),
      ...(this.deps.onPulled ? { onPulled: this.deps.onPulled } : {}),
      register: () => this.reportPending(),
      onBootstrap: async (b) => {
        if (this.open) this.open.settings = b.settings;
      },
      ...(this.deps.setTimer ? { setTimer: this.deps.setTimer } : {}),
      ...(this.deps.clearTimer ? { clearTimer: this.deps.clearTimer } : {}),
    });
    const settings = await engine.loadSettings();
    const timeZone = (await meta.getMeta(db, 'time_zone')) ?? 'America/Chicago';
    const vault = new Vault(this.deps.files, this.deps.crypto, () => {
      if (!this.dataKey) throw new Error('LOCKED');
      return this.dataKey;
    });
    const ctx: ServiceContext = {
      db,
      clock: this.clock,
      random: this.deps.crypto.randomBytes,
      deviceId,
      userId: account.userId,
      userName: account.displayName,
      timeZone,
      requestSync: () => engine.trigger('submit'),
      ...(this.deps.hooks ? { hooks: this.deps.hooks() } : {}),
    };
    this.open = { db, api, engine, clock: this.clock, vault, ctx, settings, account };

    if (this.pendingTokens) await this.adoptTokens(this.pendingTokens);
    else {
      const rt = await this.keys.openSecret(dataKey, KEYS.refreshToken);
      if (rt) this.accessToken = null; // fetched on first call through refresh()
    }
    const boot = this.pendingBootstrap;
    this.pendingTokens = null;
    this.pendingBootstrap = null;
    if (boot) await applyBootstrap(db, boot);
    await meta.setMeta(db, 'user_id', account.userId);

    this.lastActivity = this.now();
    this.scheduleInactivityCheck();
    this.set({ phase: 'unlocked', busy: false, message: null, attemptsLeft: null, needsSignIn: false });
    await this.deps.onUnlocked?.(this.open);

    // Register the device and load the briefcase on first use; afterwards a normal sync. A device
    // that could not register then (offline right after sign-in) registers at a later unlock.
    if (opts.firstSync) {
      await this.registerDevice();
      try {
        await refreshBriefcase(db, api, new Date(this.clock.now()).toISOString());
        await this.deps.onPulled?.(db).catch(() => undefined);
      } catch {
        // Offline right after sign-in: the next sync loads it.
      }
    } else void this.registerIfNeeded();
    engine.trigger('sign-in');
  }

  /** Before the store opens (sign-in). It sends this device's id so CCWIS answers with its wipe or revoke flag. */
  private async tempApi(accessToken: string): Promise<MobileApi> {
    const deviceId = await this.deviceId();
    return new MobileApi({
      baseUrl: this.deps.apiBaseUrl,
      fetch: this.deps.fetch,
      accessToken: () => accessToken,
      refresh: async () => false,
      deviceId: () => deviceId,
      newCorrelationId: () => uuidv7(this.deps.crypto.randomBytes),
      timeoutMs: () => DEFAULT_SETTINGS.requestTimeoutSeconds * 1000,
    });
  }

  private async deviceId(): Promise<string> {
    let id = await this.deps.keyStore.get(KEYS.deviceId);
    if (!id) {
      id = uuidv7(this.deps.crypto.randomBytes);
      await this.deps.keyStore.set(KEYS.deviceId, id);
    }
    return id;
  }

  /** The access token stays in memory; the refresh token is sealed with the data key (MOB-SEC-07). */
  private async adoptTokens(t: OidcTokens): Promise<void> {
    this.accessToken = t.accessToken;
    if (this.dataKey) await this.keys.sealSecret(this.dataKey, KEYS.refreshToken, t.refreshToken);
  }

  /**
   * One refresh at a time; a success also renews the offline window (MOB-AUTH-04). False when the
   * worker must sign in again. When the identity provider does not answer (no network, timeout) it
   * throws an unreachable TransportError instead: the request fails as offline and the engine tries
   * again later, so a dropped connection never asks the worker to sign in.
   */
  private refreshAccess(): Promise<boolean> {
    if (this.refreshing) return this.refreshing;
    this.refreshing = (async () => {
      try {
        if (!this.dataKey) return false;
        const rt = await this.keys.openSecret(this.dataKey, KEYS.refreshToken);
        if (!rt) return false;
        let t: OidcTokens | null;
        try {
          t = await this.deps.oidc.refresh(rt);
        } catch {
          throw new TransportError('network', null, null, '', 'Token refresh: no answer from the identity provider');
        }
        if (!t) {
          await this.keys.sealSecret(this.dataKey, KEYS.refreshToken, null);
          this.accessToken = null;
          return false;
        }
        await this.adoptTokens({ ...t, refreshToken: t.refreshToken ?? rt });
        await this.renewWindow(this.open?.settings ?? DEFAULT_SETTINGS);
        return true;
      } catch (e) {
        if (e instanceof TransportError) throw e;
        return false;
      } finally {
        this.refreshing = null;
      }
    })();
    return this.refreshing;
  }

  private async renewWindow(settings: MobileSettings): Promise<void> {
    const end = this.now() + settings.offlineWindowHours * HOUR;
    await this.deps.keyStore.set(KEYS.offlineWindowEnd, String(end));
    this.set({ offlineWindowEnd: end });
    if (this.open) await meta.setMeta(this.open.db, 'last_online_auth_at', new Date(this.now()).toISOString());
  }

  // ----- locking (MOB-AUTH-03, -04) --------------------------------------------------------------------

  /** Any touch or key press resets the inactivity timer. */
  activity(): void {
    this.lastActivity = this.now();
  }

  appStateChanged(state: 'active' | 'background' | 'inactive'): void {
    if (state === 'background') {
      this.backgroundedAt = this.now();
      this.open?.engine.setForeground(false);
      return;
    }
    if (state !== 'active') return;
    if (this.state.phase === 'starting') {
      void this.start();
      return;
    }
    const away = this.backgroundedAt === null ? 0 : this.now() - this.backgroundedAt;
    this.backgroundedAt = null;
    if (this.state.phase !== 'unlocked' || !this.open) {
      if (this.state.account && (this.state.phase === 'locked' || this.state.phase === 'expired')) void this.toLocked(this.state.account);
      return;
    }
    if (away > this.open.settings.backgroundLockSeconds * 1000 || this.windowEnded()) {
      void this.lock();
      return;
    }
    this.lastActivity = this.now();
    this.open.engine.setForeground(true);
  }

  private windowEnded(): boolean {
    return this.state.offlineWindowEnd !== null && this.now() > this.state.offlineWindowEnd;
  }

  private scheduleInactivityCheck(): void {
    const setT = this.deps.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
    const clearT = this.deps.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
    if (this.inactivityTimer) clearT(this.inactivityTimer);
    this.inactivityTimer = setT(() => {
      this.inactivityTimer = null;
      void this.checkInactivity();
    }, 15_000);
  }

  /** Exposed for tests; the timer calls it every 15 seconds. */
  async checkInactivity(): Promise<void> {
    if (!this.open || this.state.phase !== 'unlocked') return;
    const idle = this.now() - this.lastActivity;
    if (idle > this.open.settings.inactivityLockSeconds * 1000 || this.windowEnded()) {
      await this.lock();
      return;
    }
    this.scheduleInactivityCheck();
  }

  /**
   * Locks the app (MOB-AUTH-03): the unlock screen covers everything. The store stays open behind it
   * so queued work keeps syncing (MOB-SYNC-07); `toLocked` closes it when the offline window ends.
   */
  async lock(): Promise<void> {
    const open = this.open;
    if (!open || this.state.phase !== 'unlocked') return;
    const unsent = await this.countUnsent(open.db).catch(() => null);
    if (unsent !== null) await this.deps.keyStore.set(KEYS.unsentCount, String(unsent));
    const clearT = this.deps.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
    if (this.inactivityTimer) clearT(this.inactivityTimer);
    this.inactivityTimer = null;
    open.engine.setForeground(false);
    this.deps.onLocked?.();
    await this.toLocked(open.account);
  }

  /**
   * CCWIS revoked this device (API contract §5; Spec, tech §12.1): lock and stop syncing, and show the
   * sign-in screen (Project Documentation §8.7). The store closes with the queued work kept, encrypted;
   * it opens again only after an online sign-in that CCWIS accepts.
   */
  private async deviceRevoked(): Promise<void> {
    const open = this.open;
    if (!open) return;
    await this.deps.keyStore.set(KEYS.deviceRevoked, '1');
    open.engine.stop();
    // The sync cycle that saw the flag finishes first; then the store can close.
    await open.engine.settled();
    if (this.open !== open) return;
    const clearT = this.deps.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
    if (this.inactivityTimer) clearT(this.inactivityTimer);
    this.inactivityTimer = null;
    this.deps.onLocked?.();
    await this.toLocked(open.account);
  }

  /** Closes the store and drops the keys from memory. Queued work stays encrypted on the device. */
  async closeStore(): Promise<void> {
    const open = this.open;
    if (!open) return;
    const unsent = await this.countUnsent(open.db).catch(() => null);
    if (unsent !== null) await this.deps.keyStore.set(KEYS.unsentCount, String(unsent));
    open.engine.stop();
    this.open = null;
    this.dataKey = null;
    this.accessToken = null;
    await open.db.close().catch(() => undefined);
  }

  // ----- sign-out and erase (MOB-AUTH-05, MOB-SEC-03) --------------------------------------------------

  private async countUnsent(db: Database): Promise<number> {
    const extra = this.deps.extraUnsent ? await this.deps.extraUnsent(db).catch(() => 0) : 0;
    return (await outbox.allUnsentCount(db)) + extra;
  }

  /** Number of unsent items; sign-out is refused while it is above zero. */
  async unsentCount(): Promise<number> {
    if (!this.open) return Number((await this.deps.keyStore.get(KEYS.unsentCount)) ?? '0');
    return this.countUnsent(this.open.db);
  }

  async signOut(): Promise<{ ok: true } | { ok: false; unsent: number }> {
    const unsent = await this.unsentCount();
    if (unsent > 0) return { ok: false, unsent };
    if (this.open && this.dataKey) {
      const rt = await this.keys.openSecret(this.dataKey, KEYS.refreshToken);
      if (rt) await this.deps.oidc.revoke(rt).catch(() => undefined);
    }
    await this.eraseAll('sign-out');
    return { ok: true };
  }

  /** Crypto-erase: destroy the keys first, then the files (Spec, tech §4.4). */
  async eraseAll(reason: NonNullable<SessionState['erasedReason']>): Promise<void> {
    const open = this.open;
    this.open = null;
    this.dataKey = null;
    this.accessToken = null;
    this.pendingTokens = null;
    open?.engine.stop();
    await this.keys.eraseKeys();
    await open?.db.close().catch(() => undefined);
    await this.deps.deleteDatabase();
    await this.deps.files.removeAll().catch(() => undefined);
    this.deps.onLocked?.();
    this.set({ ...initial, phase: 'signed-out', erasedReason: reason });
  }
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i]! ^ b[i]!;
  return d === 0;
}
