import type { Database } from '../db/driver';
import * as outbox from '../db/repos/outbox';
import * as meta from '../db/repos/meta';
import { MobileApi, TransportError } from '../api/client';
import { DEFAULT_SETTINGS, type BootstrapResponse, type CommandResult, type MobileSettings } from '../api/types';
import { measureOffset, type Clock } from '../util/time';
import { fullJitterMs } from './backoff';
import { selectBatch } from './batch';
import type { HandlerRegistry } from './handlers';
import { applyBootstrap, pullChanges, refreshBriefcase } from './pull';

/**
 * The sync engine (Spec, tech §3.2, §6.4–§6.7, §12.1; MOB-SYNC-01..08). One code path: every save
 * goes to the device first, and this engine sends the outbox as soon as CCWIS answers.
 *
 * A cycle: probe CCWIS (GET /mobile/ping, 5 s) → bootstrap when due (settings, wipe/revoke, minimum
 * version) → send commands in batches → upload files → send again (file completions) → pull changes.
 */
export type Reachability = 'unknown' | 'online' | 'offline';
export type BlockedReason = 'auth-required' | 'update-required' | 'revoked' | null;

export interface SyncStatus {
  reachability: Reachability;
  syncing: boolean;
  /** "Sending 3 of 7" (functional spec §6). */
  progress: { sent: number; total: number } | null;
  counts: outbox.OutboxCounts;
  lastSyncAt: string | null;
  lastAttemptAt: string | null;
  nextAttemptAt: string | null;
  blocked: BlockedReason;
  /** Device clock offset from server time, ms; a warning shows past clockWarnSeconds. */
  clockOffsetMs: number;
  clockWarning: boolean;
  lowBandwidth: boolean;
  autoLowBandwidth: boolean;
  measuredKbps: number | null;
}

export interface FileStep {
  /** Uploads files whose upload URL is held; returns true when anything changed. */
  run(ctx: { api: MobileApi; lowBandwidth: boolean; settings: MobileSettings }): Promise<boolean>;
}

export interface SyncDeps {
  db: Database;
  api: MobileApi;
  clock: Clock;
  handlers: HandlerRegistry;
  appVersion: string;
  random?: () => number;
  files?: FileStep;
  /** CCWIS set this device's wipe flag: crypto-erase at once (Spec, tech §12.1). */
  onWipe?: () => Promise<void>;
  /** CCWIS revoked this device (API contract §5): the session locks it and stops syncing (Spec, tech §12.1). */
  onRevoked?: () => void;
  /** The worker must sign in online before the queue can send (401 after one refresh). */
  onAuthRequired?: () => void;
  onBootstrap?: (b: BootstrapResponse) => Promise<void> | void;
  /** After each pull (features drop data for cases that left the device, MOB-BRF-05). */
  onPulled?: (db: Database) => Promise<void>;
  /**
   * At the end of each cycle that reached CCWIS: keeps this device's registration current (API
   * contract §10). A failure does not fail the cycle; the next cycle tries again.
   */
  register?: () => Promise<void>;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (h: unknown) => void;
}

export type Trigger = 'network' | 'foreground' | 'submit' | 'interval' | 'background' | 'manual' | 'sign-in' | 'retry';

const BOOTSTRAP_EVERY_MS = 10 * 60_000;
/** "At most 25 commands or 1 MB per request" (API contract §8; Spec, tech §6.5). */
const MAX_COMMANDS_PER_REQUEST = 25;
const ATTENTION_REFERENCE_AFTER = 5;

export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((n) => Number(n) || 0);
  const pb = b.split('.').map((n) => Number(n) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

export class SyncEngine {
  private status: SyncStatus = {
    reachability: 'unknown',
    syncing: false,
    progress: null,
    counts: { unsent: 0, queued: 0, sending: 0, attention: 0, held: 0, oldestUnsentAt: null },
    lastSyncAt: null,
    lastAttemptAt: null,
    nextAttemptAt: null,
    blocked: null,
    clockOffsetMs: 0,
    clockWarning: false,
    lowBandwidth: false,
    autoLowBandwidth: false,
    measuredKbps: null,
  };
  private listeners = new Set<(s: SyncStatus) => void>();
  private running: Promise<void> | null = null;
  private again = false;
  private failures = 0;
  private timer: unknown = null;
  private debounce: unknown = null;
  private lastBootstrapAt = 0;
  private foreground = true;
  private stopped = false;
  private settingsCache: MobileSettings = DEFAULT_SETTINGS;
  private readonly stopCounting: () => void;
  /** The batch size CCWIS took after answering 413 (Request too large), kept for later cycles. */
  private batchCap: number | null = null;

  constructor(private readonly deps: SyncDeps) {
    this.stopCounting = deps.db.onChange((tables) => {
      if (tables.has('outbox') && !this.stopped) void this.refreshCounts().catch(() => undefined);
    });
  }

  // ----- status -----------------------------------------------------------------------------

  getStatus(): SyncStatus {
    return this.status;
  }

  subscribe(listener: (s: SyncStatus) => void): () => void {
    this.listeners.add(listener);
    listener(this.status);
    return () => this.listeners.delete(listener);
  }

  private set(patch: Partial<SyncStatus>): void {
    this.status = { ...this.status, ...patch };
    for (const l of this.listeners) l(this.status);
  }

  async refreshCounts(): Promise<void> {
    const low = await this.isLowBandwidth();
    this.set({ counts: await outbox.workItemCounts(this.deps.db, low), lowBandwidth: low });
  }

  settings(): MobileSettings {
    return this.settingsCache;
  }

  async loadSettings(): Promise<MobileSettings> {
    const s = await meta.getMetaJson<MobileSettings>(this.deps.db, 'settings');
    this.settingsCache = { ...DEFAULT_SETTINGS, ...(s ?? {}) };
    const offset = Number((await meta.getMeta(this.deps.db, 'clock_offset_ms')) ?? '0');
    this.deps.clock.setOffsetMs(offset);
    const minVersion = await meta.getMeta(this.deps.db, 'minimum_app_version');
    const last = await meta.getMeta(this.deps.db, 'last_sync_at');
    this.set({
      clockOffsetMs: offset,
      clockWarning: Math.abs(offset) > this.settingsCache.clockWarnSeconds * 1000,
      lastSyncAt: last,
      blocked: minVersion && compareVersions(this.deps.appVersion, minVersion) < 0 ? 'update-required' : this.status.blocked,
    });
    return this.settingsCache;
  }

  // ----- low-bandwidth mode (MOB-ATT-08; MA11 c) -----------------------------------------------

  async setLowBandwidth(on: boolean): Promise<void> {
    await meta.setMeta(this.deps.db, 'low_bandwidth', on ? '1' : '0');
    await this.refreshCounts();
    if (!on) this.trigger('manual');
  }

  private async isLowBandwidth(): Promise<boolean> {
    return (await meta.getMeta(this.deps.db, 'low_bandwidth')) === '1' || this.status.autoLowBandwidth;
  }

  // ----- scheduling (Spec, tech §3.2) ------------------------------------------------------------

  setForeground(foreground: boolean): void {
    this.foreground = foreground;
    if (foreground) this.trigger('foreground');
  }

  /** Network change, foreground, every submit, the interval and OS background tasks all call this. */
  trigger(reason: Trigger): void {
    if (this.stopped) return;
    const setT = this.deps.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
    const clearT = this.deps.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
    if (this.debounce) clearT(this.debounce);
    this.debounce = setT(() => {
      this.debounce = null;
      void this.syncNow(reason);
    }, reason === 'submit' || reason === 'manual' ? 0 : 300);
  }

  stop(): void {
    this.stopped = true;
    this.stopCounting();
    const clearT = this.deps.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
    if (this.timer) clearT(this.timer);
    if (this.debounce) clearT(this.debounce);
    this.timer = null;
    this.debounce = null;
  }

  private schedule(ms: number): void {
    if (this.stopped) return;
    const setT = this.deps.setTimer ?? ((fn: () => void, d: number) => setTimeout(fn, d));
    const clearT = this.deps.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
    if (this.timer) clearT(this.timer);
    this.set({ nextAttemptAt: new Date(this.deps.clock.now() + ms).toISOString() });
    this.timer = setT(() => {
      this.timer = null;
      if (this.foreground) void this.syncNow('interval');
    }, ms);
  }

  /** Runs one sync cycle; a call while one runs asks for another pass after it. */
  syncNow(reason: Trigger = 'manual'): Promise<void> {
    // Stopped: the store is closed or erased (lock past the window, sign-out, wipe). Nothing to do.
    if (this.stopped) return Promise.resolve();
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      try {
        do {
          this.again = false;
          await this.cycle(reason);
        } while (this.again && !this.stopped);
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  // ----- one cycle --------------------------------------------------------------------------------

  private async cycle(reason: Trigger): Promise<void> {
    const s = await this.loadSettings();
    const nowIso = () => new Date(this.deps.clock.now()).toISOString();
    this.set({ syncing: true, lastAttemptAt: nowIso() });
    try {
      await outbox.recoverInterrupted(this.deps.db, nowIso());
      await this.refreshCounts();
      if (!(await this.probe(s))) return this.offline(s);

      if (reason === 'sign-in' || Date.now() - this.lastBootstrapAt > BOOTSTRAP_EVERY_MS) {
        const ok = await this.bootstrap();
        if (!ok) return;
      }
      if (this.status.blocked === 'update-required' || this.status.blocked === 'revoked') return;

      if (!(await this.push(s))) return;
      if (this.deps.files) {
        const changed = await this.deps.files.run({ api: this.deps.api, lowBandwidth: await this.isLowBandwidth(), settings: s });
        if (changed && !(await this.push(s))) return;
      }
      // The full briefcase once (first sign-in offline, or after an erase), then changes only (Spec, tech §6.7).
      if (!(await meta.getMeta(this.deps.db, 'last_briefcase_at'))) await refreshBriefcase(this.deps.db, this.deps.api, nowIso());
      else await pullChanges(this.deps.db, this.deps.api, nowIso());
      await this.deps.onPulled?.(this.deps.db).catch(() => undefined);
      await this.deps.register?.().catch(() => undefined);
      this.deps.db.touch('case_record', 'contact', 'approval_item', 'notification', 'ref_data');
      await meta.setMeta(this.deps.db, 'last_sync_at', nowIso());
      this.failures = 0;
      this.set({ reachability: 'online', lastSyncAt: nowIso(), blocked: this.status.blocked === 'auth-required' ? null : this.status.blocked });
      this.schedule(s.foregroundSyncSeconds * 1000);
    } catch (e) {
      if (e instanceof TransportError && e.unreachable) return this.offline(s);
      if (e instanceof TransportError && e.status === 401) return this.authRequired();
      this.failures += 1;
      this.schedule(fullJitterMs(this.failures, s.backoffMinSeconds, s.backoffMaxSeconds, this.deps.random));
    } finally {
      // A wipe, a revoke or a sign-out can stop the engine and close the store during the cycle.
      if (!this.stopped) await this.refreshCounts().catch(() => undefined);
      this.set({ syncing: false, progress: null });
    }
  }

  /** Resolves when the cycle in progress, if any, has finished. */
  async settled(): Promise<void> {
    await this.running?.catch(() => undefined);
  }

  private offline(s: MobileSettings): void {
    this.failures += 1;
    this.set({ reachability: 'offline' });
    this.schedule(fullJitterMs(this.failures, s.backoffMinSeconds, s.backoffMaxSeconds, this.deps.random));
  }

  private authRequired(): void {
    this.set({ blocked: 'auth-required' });
    this.deps.onAuthRequired?.();
  }

  /** Reachable means CCWIS answered, not that the OS reports a network (Spec, tech §3.2). */
  async probe(s: MobileSettings = this.settingsCache): Promise<boolean> {
    const sent = this.deps.clock.deviceNow();
    try {
      const r = await this.deps.api.ping(s.probeTimeoutSeconds * 1000);
      const received = this.deps.clock.deviceNow();
      const offset = measureOffset(r.serverTime, sent, received);
      this.deps.clock.setOffsetMs(offset);
      await meta.setMeta(this.deps.db, 'clock_offset_ms', String(offset));
      this.set({
        reachability: 'online',
        clockOffsetMs: offset,
        clockWarning: Math.abs(offset) > s.clockWarnSeconds * 1000,
      });
      return true;
    } catch (e) {
      if (e instanceof TransportError && e.status === 401) {
        // CCWIS answered: it is reachable, but the session needs a sign-in.
        this.set({ reachability: 'online' });
        this.authRequired();
        return false;
      }
      this.set({ reachability: 'offline' });
      return false;
    }
  }

  private async bootstrap(): Promise<boolean> {
    const b = await this.deps.api.bootstrap();
    this.lastBootstrapAt = Date.now();
    await applyBootstrap(this.deps.db, b);
    await this.deps.onBootstrap?.(b);
    await this.loadSettings();
    if (b.device.status === 'wipe') {
      await this.deps.onWipe?.();
      return false;
    }
    if (b.device.status === 'revoked') {
      this.set({ blocked: 'revoked' });
      this.deps.onRevoked?.();
      return false;
    }
    if (compareVersions(this.deps.appVersion, b.minimumAppVersion) < 0) {
      this.set({ blocked: 'update-required' });
      return false;
    }
    if (this.status.blocked === 'revoked' || this.status.blocked === 'update-required') this.set({ blocked: null });
    return true;
  }

  /** Sends the outbox in batches. False when the cycle must stop (offline, sign-in needed). */
  private async push(s: MobileSettings): Promise<boolean> {
    const db = this.deps.db;
    const exclude = new Set<string>();
    // At most 25 commands per request whatever the setting says (API contract §8), and no more than
    // CCWIS last took after a 413.
    let maxCommands = Math.max(1, Math.min(s.batchMaxCommands, MAX_COMMANDS_PER_REQUEST, this.batchCap ?? Infinity));
    let sent = 0;
    const startCounts = await outbox.counts(db);
    let total = startCounts.queued;
    for (;;) {
      const open = await outbox.listByState(db, ['queued', 'attention']);
      const applied = new Set(
        (await outbox.listByState(db, ['applied'])).map((i) => i.commandId),
      );
      const lowBandwidth = await this.isLowBandwidth();
      const batch = selectBatch(open, applied, {
        now: this.deps.clock.now(),
        maxCommands,
        maxBytes: s.batchMaxBytes,
        lowBandwidth,
        exclude,
      });
      if (batch.length === 0) return true;
      total = Math.max(total, sent + batch.length);
      this.set({ progress: { sent, total } });

      const correlationId = `batch-${batch[0]!.commandId}`.slice(0, 64);
      const nowIso = new Date(this.deps.clock.now()).toISOString();
      await outbox.markSending(db, batch.map((b) => b.seq), correlationId, nowIso);
      db.touch('outbox');
      const started = Date.now();
      let response;
      try {
        response = await this.deps.api.commands(batch.map(outbox.toEnvelope));
      } catch (e) {
        if (e instanceof TransportError && e.status === 413 && batch.length > 1) {
          // Too large for CCWIS: the same commands go again at once in smaller batches. Nothing was
          // applied, so no attempt is counted and nothing waits for a backoff (API contract §8).
          for (const item of batch) await outbox.markRetry(db, item.commandId, null, nowIso, { countAttempt: false });
          maxCommands = Math.max(1, Math.floor(batch.length / 2));
          this.batchCap = maxCommands;
          continue;
        }
        await this.requeue(batch, e, s);
        if (e instanceof TransportError) {
          if (e.unreachable) {
            this.set({ reachability: 'offline' });
            return false;
          }
          if (e.status === 401) {
            this.authRequired();
            return false;
          }
        }
        throw e;
      }
      this.measure(batch, Date.now() - started, s);
      const byId = new Map(response.results.map((r) => [r.commandId, r]));
      for (const item of batch) {
        const result = byId.get(item.commandId);
        if (!result) {
          await outbox.markRetry(db, item.commandId, null, new Date(this.deps.clock.now()).toISOString(), { countAttempt: false });
          exclude.add(item.commandId);
          continue;
        }
        if (result.result === 'dependency-pending') exclude.add(item.commandId);
        await this.applyResult(item, result, s);
        if (result.result === 'applied' || result.result === 'duplicate') sent += 1;
      }
      this.set({ progress: { sent, total } });
      db.touch('outbox', 'contact', 'attachment', 'assessment', 'body_diagram', 'safety_check', 'conflict');
    }
  }

  private measure(batch: readonly outbox.OutboxItem[], ms: number, s: MobileSettings): void {
    const bytes = batch.reduce((n, b) => n + b.sizeBytes, 0);
    if (bytes < 2048 || ms <= 0) return;
    const kbps = (bytes * 8) / ms; // bits per ms = kbit/s
    this.set({ measuredKbps: Math.round(kbps), autoLowBandwidth: kbps < s.lowBandwidthKbps });
  }

  private async requeue(batch: readonly outbox.OutboxItem[], error: unknown, s: MobileSettings): Promise<void> {
    const nowIso = new Date(this.deps.clock.now()).toISOString();
    const body =
      error instanceof TransportError
        ? { code: error.code ?? error.kind.toUpperCase(), message: error.message, correlationId: error.correlationId }
        : { code: 'INTERNAL', message: String(error) };
    for (const item of batch) {
      const next = new Date(
        this.deps.clock.now() + fullJitterMs(item.attempts + 1, s.backoffMinSeconds, s.backoffMaxSeconds, this.deps.random),
      ).toISOString();
      const unreachable = error instanceof TransportError && (error.unreachable || error.status === 401);
      await outbox.markRetry(this.deps.db, item.commandId, unreachable ? null : next, nowIso, { countAttempt: !unreachable, error: body });
    }
  }

  /** One command's outcome (Spec, tech §6.4 and §12.1; API contract §8.3). */
  private async applyResult(item: outbox.OutboxItem, result: CommandResult, s: MobileSettings): Promise<void> {
    const db = this.deps.db;
    const handler = this.deps.handlers.get(item.type);
    const nowIso = new Date(this.deps.clock.now()).toISOString();
    await db.transaction(async (tx) => {
      switch (result.result) {
        case 'applied':
        case 'duplicate':
          await outbox.markApplied(tx, item.commandId, result, nowIso);
          await handler?.onApplied?.(tx, item, result, nowIso);
          return;
        case 'dependency-pending':
          await outbox.markRetry(tx, item.commandId, null, nowIso, { countAttempt: false });
          return;
        case 'retry': {
          const attempts = item.attempts + 1;
          const next = new Date(this.deps.clock.now() + fullJitterMs(attempts, s.backoffMinSeconds, s.backoffMaxSeconds, this.deps.random));
          await outbox.markRetry(tx, item.commandId, next.toISOString(), nowIso, { countAttempt: true, error: result.error });
          return;
        }
        default: {
          const reason =
            result.reason === 'access-lost'
              ? 'access-lost'
              : result.error?.code === 'IDEMPOTENCY_MISMATCH'
                ? 'idempotency-mismatch'
                : result.result;
          await outbox.markAttention(tx, item.commandId, result.error ?? { code: result.result, message: result.result }, reason, nowIso);
          await handler?.onAttention?.(tx, item, { ...result, ...(reason === 'access-lost' ? { reason: 'access-lost' } : {}) }, nowIso);
        }
      }
    });
  }
}

/** Shows the reference to quote to support after five failed attempts (Spec, tech §12.1). */
export function showsReference(item: Pick<outbox.OutboxItem, 'attempts' | 'state'>): boolean {
  return item.attempts >= ATTENTION_REFERENCE_AFTER || item.state === 'attention';
}
