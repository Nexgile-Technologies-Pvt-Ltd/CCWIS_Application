import type { Sql } from '@/core/db/driver';
import * as outbox from '@/core/db/repos/outbox';
import { toZonedIso } from '@/core/util/time';
import { newId, nowIso, type ServiceContext } from '@/services/context';
import * as repo from './repo';
import type { Position } from './ports';
import { SAFETY_PLACEHOLDERS } from './settings';

/**
 * MOB-SAFE-03 and MOB-SEC-11 (MA15, TA676): the worker's location is kept only while a field
 * activity is in progress (a checked-in visit) and only after the worker agreed on screen. Points
 * outside that window are dropped, never stored. Points are queued as location.track commands
 * (`{ time, latitude, longitude, accuracy }`, API contract §8.2) and deleted from the device once
 * CCWIS holds them. Who may see them and for how long is decision D22, on the server.
 */

/** One point as sent to CCWIS. */
export interface TrackPoint {
  time: string;
  latitude: number;
  longitude: number;
  accuracy: number | null;
}

export interface TrackPayload {
  reason: 'tracking' | 'emergency';
  /** The visit (safety check) the points belong to; null for an emergency outside a visit. */
  activityId: string | null;
  /** MOB-SAFE-02 only: the emergency these points belong to, and whom the worker called. */
  emergencyId?: string;
  called?: '911' | 'supervisor' | null;
  points: TrackPoint[];
}

export function validPosition(p: Position): boolean {
  return (
    Number.isFinite(p.time) &&
    Number.isFinite(p.latitude) &&
    Number.isFinite(p.longitude) &&
    p.latitude >= -90 &&
    p.latitude <= 90 &&
    p.longitude >= -180 &&
    p.longitude <= 180 &&
    (p.accuracy === null || (Number.isFinite(p.accuracy) && p.accuracy >= 0))
  );
}

export function toTrackPoint(p: Position, timeZone: string): TrackPoint {
  return {
    time: toZonedIso(p.time, timeZone),
    latitude: p.latitude,
    longitude: p.longitude,
    accuracy: p.accuracy === null ? null : Math.round(p.accuracy * 10) / 10,
  };
}

/**
 * Stores points the OS delivered for a visit. Only the open visit the worker consented for, and only
 * points between its check-in and now, are kept. Returns how many were stored.
 */
export async function recordPoints(ctx: ServiceContext, activityId: string, positions: readonly Position[]): Promise<number> {
  let stored = 0;
  let queued = 0;
  await ctx.db.transaction(async (tx) => {
    const check = await repo.getCheck(tx, activityId);
    if (!check || check.state !== 'open' || !check.locationConsent) return;
    const from = Date.parse(check.checkedInAt);
    // A small allowance for the OS's own clock, which is not corrected to server time.
    const until = ctx.clock.now() + 60_000;
    for (const p of positions) {
      if (!validPosition(p) || p.time < from - 60_000 || p.time > until) continue;
      await repo.insertPoint(tx, { activityId, ...toTrackPoint(p, ctx.timeZone) });
      stored += 1;
    }
    if (stored > 0 && (await dueToQueue(tx, ctx, activityId))) queued = (await queueActivityPoints(tx, ctx, activityId)).length;
  });
  if (stored > 0) ctx.db.touch('location_point', 'outbox');
  // A sync only when points were queued, not for every OS delivery (battery, MA15).
  if (queued > 0) ctx.requestSync?.('submit');
  return stored;
}

async function dueToQueue(tx: Sql, ctx: ServiceContext, activityId: string): Promise<boolean> {
  const unsent = await repo.unsentPoints(tx, activityId);
  if (unsent.length >= SAFETY_PLACEHOLDERS.locationPointsPerCommand) return true;
  const last = await tx.get<{ at: string | null }>(
    `SELECT MAX(created_at) AS at FROM outbox WHERE type = 'location.track' AND record_id = ?`,
    [activityId],
  );
  // The first point of a visit goes at once, so the supervisor sees where the visit started.
  if (!last?.at) return true;
  return ctx.clock.now() - Date.parse(last.at) >= SAFETY_PLACEHOLDERS.locationQueueMinutes * 60_000;
}

/**
 * Moves a visit's stored points into location.track commands (at most locationPointsPerCommand
 * each). The outbox then holds them until CCWIS confirms; call inside the caller's transaction.
 */
export async function queueActivityPoints(tx: Sql, ctx: ServiceContext, activityId: string): Promise<string[]> {
  const points = await repo.unsentPoints(tx, activityId);
  if (!points.length) return [];
  const dependsOn = await tx.all<{ command_id: string }>(
    `SELECT command_id FROM outbox WHERE record_id = ? AND type = 'safety.check-in' AND state <> 'superseded' ORDER BY seq DESC LIMIT 1`,
    [activityId],
  );
  const now = nowIso(ctx);
  const capturedAt = toZonedIso(ctx.clock.now(), ctx.timeZone);
  const ids: string[] = [];
  for (let i = 0; i < points.length; i += SAFETY_PLACEHOLDERS.locationPointsPerCommand) {
    const chunk = points.slice(i, i + SAFETY_PLACEHOLDERS.locationPointsPerCommand);
    const payload: TrackPayload = {
      reason: 'tracking',
      activityId,
      points: chunk.map((p) => ({ time: p.time, latitude: p.latitude, longitude: p.longitude, accuracy: p.accuracy })),
    };
    const commandId = newId(ctx);
    await outbox.enqueue(tx, {
      commandId,
      type: 'location.track',
      caseRef: null,
      recordId: activityId,
      dependsOn: dependsOn.map((d) => d.command_id),
      payload,
      capturedAt,
      clockOffsetMs: ctx.clock.offsetMs(),
      priority: outbox.PRIORITY.safety,
      now,
    });
    await repo.markPointsQueued(
      tx,
      chunk.map((p) => p.id),
    );
    ids.push(commandId);
  }
  return ids;
}

/** Queues whatever the open visit has stored now (before a sync, or when the screen opens). */
export async function flushLocation(ctx: ServiceContext): Promise<string[]> {
  const check = await repo.openCheck(ctx.db);
  if (!check) return [];
  const ids = await ctx.db.transaction((tx) => queueActivityPoints(tx, ctx, check.id));
  if (ids.length) ctx.db.touch('location_point', 'outbox');
  return ids;
}

/**
 * Where the background location task hands its points. While the store is open (also behind the
 * lock screen, SessionController.backgroundSession()) they are written at once; while it is closed
 * they wait in memory and are written at the next unlock. The visit is the open check-in unless the
 * task names one. Positions outside a consented visit are dropped by recordPoints.
 */
export class LocationSink {
  private buffer: { activityId: string | null; positions: Position[] }[] = [];
  static readonly MAX_BUFFERED = 2000;

  constructor(private readonly session: () => ServiceContext | null) {}

  async deliver(positions: readonly Position[], activityId: string | null = null): Promise<number> {
    const ctx = this.session();
    if (!ctx) {
      this.buffer.push({ activityId, positions: [...positions] });
      let total = this.buffered();
      while (total > LocationSink.MAX_BUFFERED && this.buffer.length) total -= this.buffer.shift()!.positions.length;
      return 0;
    }
    return (await this.flush()) + (await this.write(ctx, activityId, positions));
  }

  /** Writes buffered points once the store is open again. */
  async flush(): Promise<number> {
    const ctx = this.session();
    if (!ctx || !this.buffer.length) return 0;
    const pending = this.buffer;
    this.buffer = [];
    let n = 0;
    for (const b of pending) n += await this.write(ctx, b.activityId, b.positions);
    return n;
  }

  /** Drops buffered points (sign-out or erase: they belong to no visit on this device any more). */
  clear(): void {
    this.buffer = [];
  }

  buffered(): number {
    return this.buffer.reduce((n, b) => n + b.positions.length, 0);
  }

  private async write(ctx: ServiceContext, activityId: string | null, positions: readonly Position[]): Promise<number> {
    const id = activityId ?? (await repo.openCheck(ctx.db))?.id;
    return id ? recordPoints(ctx, id, positions) : 0;
  }
}
