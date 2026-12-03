import type { Sql } from '@/core/db/driver';
import * as brief from '@/core/db/repos/briefcase';
import * as outbox from '@/core/db/repos/outbox';
import type { CaseUser } from '@/core/api/types';
import { toZonedIso } from '@/core/util/time';
import { deviceNowIso, newId, nowIso, type ServiceContext } from '@/services/context';
import * as repo from './repo';
import { toTrackPoint, validPosition, type TrackPayload } from './location';
import type { EmergencyLocator, Launcher, Position } from './ports';
import { EMERGENCY_NUMBER, SAFETY_PLACEHOLDERS } from './settings';

/**
 * MOB-SAFE-02 (MA14 f, TA676): an emergency control calls 911 or the supervisor and, with any
 * connection, sends the worker's location to the supervisor.
 *
 * Pressing the control saves an emergency on the device and queues its location as a location.track
 * command with `reason: "emergency"` (API contract §8.2, proposed), before the dialer opens: on iOS
 * the app may be suspended during the call. The command has the safety priority and no case
 * reference or dependency, so nothing in the queue holds it back; CCWIS (C14) alerts the supervisor.
 * A fresher position, when the OS has one shortly after, follows as a second command for the same
 * emergency. Pressing the control is the worker's consent to share that position; the rest of the
 * emergency workflow is decision D22.
 */

export interface EmergencyContact {
  kind: repo.EmergencyCall;
  /** Button label. */
  label: string;
  /** What the dialer receives (digits; an extension follows a pause). */
  dial: string;
  /** The supervisor's name, from the case. */
  name?: string;
}

/** Digits for tel:, keeping a leading +; an extension follows a pause (","). */
export function dialString(phone: string, extension?: string | null): string | null {
  const digits = phone.replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '');
  if (digits.replace('+', '').length < 3) return null;
  const ext = (extension ?? '').replace(/\D/g, '');
  return ext ? `${digits},${ext}` : digits;
}

/**
 * The supervisor to call: the one on the case of the visit in progress, otherwise the supervisor on
 * most of the worker's cases. Only one with a work phone in CCWIS (authz.ts) can be called.
 */
export async function supervisorToCall(db: Sql): Promise<CaseUser | null> {
  const open = await repo.openCheck(db);
  if (open?.caseKind && open.caseId) {
    const c = await brief.getCase(db, open.caseKind, open.caseId);
    if (c?.data.supervisor?.phone) return c.data.supervisor;
  }
  const counts = new Map<string, { user: CaseUser; n: number }>();
  for (const c of await brief.listCases(db)) {
    const s = c.data.supervisor;
    if (!s?.phone) continue;
    const e = counts.get(s.id) ?? { user: s, n: 0 };
    e.n += 1;
    counts.set(s.id, e);
  }
  return [...counts.values()].sort((a, b) => b.n - a.n)[0]?.user ?? null;
}

export async function emergencyContacts(db: Sql): Promise<EmergencyContact[]> {
  const out: EmergencyContact[] = [{ kind: '911', label: `Call ${EMERGENCY_NUMBER}`, dial: EMERGENCY_NUMBER }];
  const s = await supervisorToCall(db);
  const dial = s?.phone ? dialString(s.phone, s.phoneExtension) : null;
  if (s && dial) out.push({ kind: 'supervisor', label: 'Call your supervisor', dial, name: s.name });
  return out;
}

async function enqueueEmergencyPoints(
  tx: Sql,
  ctx: ServiceContext,
  e: Pick<repo.Emergency, 'id' | 'activityId' | 'called'>,
  positions: readonly Position[],
): Promise<string> {
  const commandId = newId(ctx);
  const payload: TrackPayload = {
    reason: 'emergency',
    activityId: e.activityId,
    emergencyId: e.id,
    called: e.called,
    points: positions.filter(validPosition).map((p) => toTrackPoint(p, ctx.timeZone)),
  };
  const capturedAt = toZonedIso(ctx.clock.now(), ctx.timeZone);
  await outbox.enqueue(tx, {
    commandId,
    type: 'location.track',
    caseRef: null,
    recordId: e.id,
    payload,
    capturedAt,
    clockOffsetMs: ctx.clock.offsetMs(),
    priority: outbox.PRIORITY.safety,
    now: nowIso(ctx),
  });
  return commandId;
}

/** Saves the emergency and queues its location (or none, when the OS has no position). */
export async function raiseEmergency(
  ctx: ServiceContext,
  input: { called: repo.EmergencyCall | null; position: Position | null },
): Promise<{ emergencyId: string; commandId: string }> {
  const emergencyId = newId(ctx);
  const raisedAt = toZonedIso(ctx.clock.now(), ctx.timeZone);
  const commandId = await ctx.db.transaction(async (tx) => {
    const open = await repo.openCheck(tx);
    const e: repo.Emergency = {
      id: emergencyId,
      activityId: open?.id ?? null,
      called: input.called,
      raisedAt,
      raisedDeviceAt: deviceNowIso(ctx),
      updatedAt: nowIso(ctx),
    };
    await repo.insertEmergency(tx, e);
    return enqueueEmergencyPoints(tx, ctx, e, input.position ? [input.position] : []);
  });
  ctx.db.touch('outbox');
  ctx.requestSync?.('submit');
  return { emergencyId, commandId };
}

/** A later, fresher position for the same emergency. */
export async function addEmergencyFix(ctx: ServiceContext, emergencyId: string, position: Position): Promise<string | null> {
  if (!validPosition(position)) return null;
  const commandId = await ctx.db.transaction(async (tx) => {
    const e = await repo.getEmergency(tx, emergencyId);
    if (!e) return null;
    return enqueueEmergencyPoints(tx, ctx, e, [position]);
  });
  if (commandId) {
    ctx.db.touch('outbox');
    ctx.requestSync?.('submit');
  }
  return commandId;
}

export type EmergencyResult =
  | { ok: true; emergencyId: string; dialed: boolean; locationQueued: boolean }
  | { ok: false; reason: 'no-supervisor-phone' };

/**
 * The emergency control: queue the alert with the last known position, open the dialer, then add a
 * fresh position if the OS gives one in time.
 */
export async function startEmergency(
  ctx: ServiceContext,
  deps: { launcher: Launcher; locator: EmergencyLocator },
  call: repo.EmergencyCall,
): Promise<EmergencyResult> {
  const contact = (await emergencyContacts(ctx.db)).find((c) => c.kind === call);
  if (!contact) return { ok: false, reason: 'no-supervisor-phone' };
  const last = await deps.locator.lastKnown().catch(() => null);
  const { emergencyId } = await raiseEmergency(ctx, { called: call, position: last });
  const dialed = await deps.launcher.dial(contact.dial).catch(() => false);
  const fresh = await deps.locator.current(SAFETY_PLACEHOLDERS.emergencyFixTimeoutMs).catch(() => null);
  let added = false;
  if (fresh && (!last || fresh.time > last.time)) added = (await addEmergencyFix(ctx, emergencyId, fresh)) !== null;
  return { ok: true, emergencyId, dialed, locationQueued: !!last || added };
}

/** Whether CCWIS has the emergency yet (shown on the safety screen). */
export async function emergencySent(db: Sql, emergencyId: string): Promise<boolean> {
  const items = await outbox.listForRecord(db, emergencyId);
  return items.some((i) => i.type === 'location.track' && i.state === 'applied');
}
