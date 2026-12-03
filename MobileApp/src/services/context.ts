import type { Database, Sql } from '@/core/db/driver';
import type { CaseKind } from '@/core/api/types';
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
  /** Feature hooks the services call (src/features/registry.ts serviceHooks()). */
  hooks?: ServiceHooks;
}

/** A contact note was queued for CCWIS (first submit, a fix after a refusal, a correction, a merged conflict). */
export interface NoteSubmitted {
  contactId: string;
  caseKind: CaseKind;
  caseId: string;
  /** The command now carrying the note; records that depend on the note point to it. */
  commandId: string;
  type: 'contact.record' | 'contact.update';
  now: string;
}

/** Runs inside the submit transaction, so the note and everything tied to it queue together. */
export type NoteSubmittedHook = (tx: Sql, ctx: ServiceContext, e: NoteSubmitted) => Promise<void>;

export interface ServiceHooks {
  onNoteSubmitted: readonly NoteSubmittedHook[];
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
