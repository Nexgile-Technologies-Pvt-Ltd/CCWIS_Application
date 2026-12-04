import { randomBytes } from 'node:crypto';
import { MobileApi } from '../src/core/api/client';
import { createDatabase, type Database } from '../src/core/db/driver';
import { migrate } from '../src/core/db/schema';
import { allHandlers, allMigrations, serviceHooks } from '../src/features/registry';
import { createSqlJsDriver } from '../src/core/db/testing/sqljs-driver';
import { SyncEngine, type SyncDeps } from '../src/core/sync/engine';
import type { HandlerRegistry } from '../src/core/sync/handlers';
import { createClock, type Clock } from '../src/core/util/time';
import { uuidv7 } from '../src/core/util/ids';
import type { ServiceContext } from '../src/services/context';
import { StandInServer } from './stand-in-ccwis/src/server';

export const ORIGIN = 'http://stand-in.ccwis.test';
export const random = (n: number) => new Uint8Array(randomBytes(n));

/**
 * One simulated phone: its own encrypted-store stand-in (sql.js), clock, API client and sync engine,
 * talking to an in-process stand-in CCWIS. Timers are collected, never fired on their own, so a
 * test decides when the next sync runs.
 */
export interface TestDevice {
  db: Database;
  api: MobileApi;
  engine: SyncEngine;
  clock: Clock;
  ctx: ServiceContext;
  deviceId: string;
  handlers: HandlerRegistry;
  tokens: { access: string | null; refresh: string | null };
  events: { wiped: number; authRequired: number };
  timers: { fn: () => void; ms: number }[];
}

export async function createDevice(
  server: StandInServer,
  opts: { username?: string; deviceSkewMs?: number; appVersion?: string; engine?: Partial<SyncDeps> } = {},
): Promise<TestDevice> {
  const username = opts.username ?? 'worker1';
  const db = createDatabase(await createSqlJsDriver());
  await migrate(db, allMigrations());
  const clock = createClock(() => Date.now() + (opts.deviceSkewMs ?? 0));
  const signed = server.signIn(username, ORIGIN);
  const tokens = { access: signed.access_token as string | null, refresh: signed.refresh_token as string | null };
  const deviceId = uuidv7(random);
  const events = { wiped: 0, authRequired: 0 };
  const timers: { fn: () => void; ms: number }[] = [];
  const api = new MobileApi({
    baseUrl: `${ORIGIN}/api/v1`,
    fetch: server.fetch as typeof fetch,
    accessToken: () => tokens.access,
    async refresh() {
      if (!tokens.refresh) return false;
      const res = await server.fetch(`${ORIGIN}/realms/ccwis/protocol/openid-connect/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'refresh_token', client_id: 'ccwis-mobile', refresh_token: tokens.refresh }).toString(),
      });
      if (!res.ok) {
        tokens.access = null;
        tokens.refresh = null;
        return false;
      }
      const t = (await res.json()) as { access_token: string; refresh_token: string };
      tokens.access = t.access_token;
      tokens.refresh = t.refresh_token;
      return true;
    },
    deviceId: () => deviceId,
    newCorrelationId: () => uuidv7(random),
    timeoutMs: () => 30_000,
  });
  const handlers = allHandlers();
  const engine = new SyncEngine({
    db,
    api,
    clock,
    handlers,
    appVersion: opts.appVersion ?? '1.0.0',
    random: () => 0.5,
    onWipe: async () => {
      events.wiped += 1;
    },
    onAuthRequired: () => {
      events.authRequired += 1;
    },
    setTimer: (fn, ms) => {
      const t = { fn, ms };
      timers.push(t);
      return t;
    },
    clearTimer: (h) => {
      const i = timers.indexOf(h as (typeof timers)[number]);
      if (i >= 0) timers.splice(i, 1);
    },
    ...opts.engine,
  });
  const user = server.user(username);
  const ctx: ServiceContext = {
    db,
    clock,
    random,
    deviceId,
    userId: user.id,
    userName: user.displayName,
    timeZone: server.state.timeZone,
    hooks: serviceHooks(),
  };
  return { db, api, engine, clock, ctx, deviceId, handlers, tokens, events, timers };
}

/** POST a test switch on the stand-in CCWIS. */
export async function sw(server: StandInServer, path: string, body: object = {}): Promise<unknown> {
  const res = await server.fetch(`${ORIGIN}/__stand-in${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.json();
}
