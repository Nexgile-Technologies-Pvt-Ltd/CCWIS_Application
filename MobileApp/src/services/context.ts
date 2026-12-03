import type { Database } from '@/core/db/driver';
import type { Clock } from '@/core/util/time';
import { uuidv7, type RandomBytes } from '@/core/util/ids';

/**
 * What every application service needs (Spec, tech §4.2: "one service per user action; each writes
 * local data and the outbox in one local transaction"). Services are plain TypeScript, so they run in
 * Node tests; the app passes the platform's database, clock and random source.
 */
export interface ServiceContext {
  db: Database;
  clock: Clock;
  random: RandomBytes;
  deviceId: string;
  userId: string;
  userName: string;
  timeZone: string;
  /** Asks the sync engine to send now (every submit is a sync trigger, Spec, tech §3.2). */
  requestSync?: (reason: 'submit') => void;
}

export function newId(ctx: Pick<ServiceContext, 'random' | 'clock'>): string {
  return uuidv7(ctx.random, ctx.clock.now());
}

export function nowIso(ctx: Pick<ServiceContext, 'clock'>): string {
  return new Date(ctx.clock.now()).toISOString();
}

export function deviceNowIso(ctx: Pick<ServiceContext, 'clock'>): string {
  return new Date(ctx.clock.deviceNow()).toISOString();
}
