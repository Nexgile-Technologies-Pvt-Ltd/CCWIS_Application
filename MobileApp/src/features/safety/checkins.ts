import type { Sql } from '@/core/db/driver';
import * as brief from '@/core/db/repos/briefcase';
import * as outbox from '@/core/db/repos/outbox';
import type { CaseKind } from '@/core/api/types';
import type { ErrorDetail } from '@/core/shared';
import { toZonedIso } from '@/core/util/time';
import { deviceNowIso, newId, nowIso, type ServiceContext } from '@/services/context';
import * as repo from './repo';
import { queueActivityPoints } from './location';
import type { LocationTracker, VisitReminders } from './ports';
import { SAFETY_PLACEHOLDERS } from './settings';

/**
 * MOB-SAFE-01 (MA14 f): check in and out of each visit with an expected duration; a local reminder
 * near the end; an overdue check-out alerts the supervisor at the first connection.
 *
 * The check-in and check-out are saved on the device at once and queued as safety.check-in and
 * safety.check-out commands (API contract §8.2), which send before everything else (tech §6.5).
 * They carry no case reference in the envelope, so a paused or busy case queue never holds a safety
 * event back; the case is named in the payload. CCWIS (server change C14) alerts the supervisor when
 * the expected end passes with no check-out: as soon as the check-in reaches it, which is the
 * device's first connection.
 */

export const CHECK_MESSAGES = {
  minutes: 'Enter how long the visit will take, in whole minutes from 1 to 1,440.',
  alreadyCheckedIn: 'Check out of your current visit first.',
  caseNotOnDevice: 'This case is not on this device.',
  notCheckedIn: 'This visit is already checked out.',
} as const;

/** Local reminder text: no case data on a locked screen (MOB-SEC-05, D15). */
export const REMINDER_TEXT = {
  title: 'Visit check-out',
  body: 'Your visit is due to end soon. Check out when you leave.',
} as const;

export interface SafetyDeps {
  reminders?: VisitReminders;
  tracker?: LocationTracker;
}

export interface CheckInInput {
  caseKind: CaseKind;
  caseId: string;
  /** Whole minutes, 1 to SAFETY_PLACEHOLDERS.maxExpectedMinutes. */
  expectedMinutes: number;
  /** MOB-SAFE-03: the worker agreed on screen to share their location during this visit. */
  shareLocation: boolean;
}

export type CheckInResult =
  | { ok: true; checkId: string; commandId: string; reminderId: string | null; trackingStarted: boolean }
  | { ok: false; errors: ErrorDetail[] };

export function validateExpectedMinutes(minutes: number): ErrorDetail | null {
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > SAFETY_PLACEHOLDERS.maxExpectedMinutes)
    return { field: 'expectedMinutes', code: 'INVALID', message: CHECK_MESSAGES.minutes };
  return null;
}

/** When the reminder fires: the lead time before the expected end, or at the end for a short visit. */
export function reminderTime(checkedInMs: number, expectedEndMs: number, leadMinutes = SAFETY_PLACEHOLDERS.reminderLeadMinutes): number {
  const at = expectedEndMs - leadMinutes * 60_000;
  return at > checkedInMs ? at : expectedEndMs;
}

/** The check-in command of a visit (the check-out and location points depend on it). */
export async function checkInCommandId(db: Sql, checkId: string): Promise<string | null> {
  const items = await outbox.listForRecord(db, checkId);
  const live = items.filter((i) => i.type === 'safety.check-in' && i.state !== 'superseded');
  return live[live.length - 1]?.commandId ?? null;
}

export async function checkIn(ctx: ServiceContext, input: CheckInInput, deps: SafetyDeps = {}): Promise<CheckInResult> {
  const minutesError = validateExpectedMinutes(input.expectedMinutes);
  if (minutesError) return { ok: false, errors: [minutesError] };
  if (!(await brief.getCase(ctx.db, input.caseKind, input.caseId)))
    return { ok: false, errors: [{ field: 'caseId', code: 'NOT_ON_DEVICE', message: CHECK_MESSAGES.caseNotOnDevice }] };
  if (await repo.openCheck(ctx.db)) return { ok: false, errors: [{ code: 'ALREADY_CHECKED_IN', message: CHECK_MESSAGES.alreadyCheckedIn }] };

  // Whole seconds, as the stored times carry them, so the reminder lines up with the expected end.
  const nowMs = Math.floor(ctx.clock.now() / 1000) * 1000;
  const endMs = nowMs + input.expectedMinutes * 60_000;
  const checkId = newId(ctx);
  const commandId = newId(ctx);
  const checkedInAt = toZonedIso(nowMs, ctx.timeZone);
  const expectedEndAt = toZonedIso(endMs, ctx.timeZone);
  const now = nowIso(ctx);
  await ctx.db.transaction(async (tx) => {
    await repo.insertCheck(tx, {
      id: checkId,
      caseKind: input.caseKind,
      caseId: input.caseId,
      checkedInAt,
      checkedInDeviceAt: deviceNowIso(ctx),
      expectedEndAt,
      locationConsent: input.shareLocation,
      updatedAt: now,
    });
    await outbox.enqueue(tx, {
      commandId,
      type: 'safety.check-in',
      caseRef: null,
      recordId: checkId,
      payload: {
        caseKind: input.caseKind,
        caseId: input.caseId,
        checkedInAt,
        expectedEndAt,
        locationConsent: input.shareLocation,
      },
      capturedAt: checkedInAt,
      clockOffsetMs: ctx.clock.offsetMs(),
      priority: outbox.PRIORITY.safety,
      now,
    });
  });
  ctx.db.touch('safety_check', 'outbox');

  // Device side effects after the commit: the check-in stands even if a reminder cannot be set.
  let reminderId: string | null = null;
  if (deps.reminders) {
    // The OS fires local notifications by the device's own clock, not the corrected one (tech §3.2).
    const deviceAt = reminderTime(nowMs, endMs) - ctx.clock.offsetMs();
    reminderId = await deps.reminders.schedule(deviceAt, checkId).catch(() => null);
    if (reminderId) await repo.setReminderId(ctx.db, checkId, reminderId);
  }
  let trackingStarted = false;
  if (input.shareLocation && deps.tracker) trackingStarted = await deps.tracker.start(checkId).catch(() => false);
  ctx.requestSync?.('submit');
  return { ok: true, checkId, commandId, reminderId, trackingStarted };
}

export type CheckOutResult = { ok: true; commandId: string } | { ok: false; errors: ErrorDetail[] };

/** Check-out: closes the visit, queues its last location points and the check-out, stops tracking. */
export async function checkOut(ctx: ServiceContext, checkId: string, deps: SafetyDeps = {}): Promise<CheckOutResult> {
  const check = await repo.getCheck(ctx.db, checkId);
  if (!check || check.state !== 'open') return { ok: false, errors: [{ code: 'NOT_CHECKED_IN', message: CHECK_MESSAGES.notCheckedIn }] };
  const nowMs = ctx.clock.now();
  const checkedOutAt = toZonedIso(Math.max(nowMs, Date.parse(check.checkedInAt)), ctx.timeZone);
  const now = nowIso(ctx);
  const commandId = newId(ctx);
  if (deps.tracker) await deps.tracker.stop().catch(() => undefined);
  await ctx.db.transaction(async (tx) => {
    await queueActivityPoints(tx, ctx, checkId);
    await repo.closeCheck(tx, checkId, checkedOutAt, now);
    const dependsOn = await checkInCommandId(tx, checkId);
    await outbox.enqueue(tx, {
      commandId,
      type: 'safety.check-out',
      caseRef: null,
      recordId: checkId,
      dependsOn: dependsOn ? [dependsOn] : [],
      payload: { checkedOutAt },
      capturedAt: checkedOutAt,
      clockOffsetMs: ctx.clock.offsetMs(),
      priority: outbox.PRIORITY.safety,
      now,
    });
  });
  ctx.db.touch('safety_check', 'location_point', 'outbox');
  if (check.reminderId && deps.reminders) await deps.reminders.cancel(check.reminderId).catch(() => undefined);
  ctx.requestSync?.('submit');
  return { ok: true, commandId };
}

export type CheckPhase = 'in-progress' | 'due-soon' | 'overdue' | 'checked-out';

export interface CheckStatus {
  phase: CheckPhase;
  /** Minutes to the expected end; negative when overdue. Null once checked out. */
  minutesLeft: number | null;
}

/** What the safety screen shows for a visit, by corrected time (tech §3.2). */
export function checkStatus(check: Pick<repo.SafetyCheck, 'state' | 'expectedEndAt'>, nowMs: number): CheckStatus {
  if (check.state === 'closed') return { phase: 'checked-out', minutesLeft: null };
  const left = (Date.parse(check.expectedEndAt) - nowMs) / 60_000;
  const minutesLeft = left >= 0 ? Math.ceil(left) : Math.floor(left);
  if (left < 0) return { phase: 'overdue', minutesLeft };
  if (left <= SAFETY_PLACEHOLDERS.reminderLeadMinutes) return { phase: 'due-soon', minutesLeft };
  return { phase: 'in-progress', minutesLeft };
}

export type SendState = 'waiting' | 'sent' | 'needs-attention';

/** Whether CCWIS holds the check-in and check-out yet (shown beside the visit, MOB-SYNC-03). */
export async function checkSendState(db: Sql, checkId: string): Promise<{ checkIn: SendState | null; checkOut: SendState | null }> {
  const items = (await outbox.listForRecord(db, checkId)).filter((i) => i.state !== 'superseded');
  const of = (type: 'safety.check-in' | 'safety.check-out'): SendState | null => {
    const last = items.filter((i) => i.type === type).pop();
    if (!last) return null;
    return last.state === 'applied' ? 'sent' : last.state === 'attention' ? 'needs-attention' : 'waiting';
  };
  return { checkIn: of('safety.check-in'), checkOut: of('safety.check-out') };
}

/**
 * After the app starts again with a visit still open: the reminder is already with the OS; location
 * tracking restarts if the worker consented and the OS stopped it.
 */
export async function resumeSafety(ctx: ServiceContext, deps: SafetyDeps = {}): Promise<{ checkId: string | null; tracking: boolean }> {
  const check = await repo.openCheck(ctx.db);
  if (!check) {
    if (deps.tracker && (await deps.tracker.isRunning().catch(() => false))) await deps.tracker.stop().catch(() => undefined);
    return { checkId: null, tracking: false };
  }
  if (!check.locationConsent || !deps.tracker) return { checkId: check.id, tracking: false };
  const running = await deps.tracker.isRunning().catch(() => false);
  const tracking = running || (await deps.tracker.start(check.id).catch(() => false));
  return { checkId: check.id, tracking };
}
