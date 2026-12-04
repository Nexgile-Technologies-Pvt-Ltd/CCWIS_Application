// Stand-in CCWIS handlers for worker safety (server change C14): safety.check-in, safety.check-out and
// location.track (API contract §8.2), the overdue check-out alert and the emergency alert to the
// supervisor (MOB-SAFE-01..03). Synthetic data only. Who may see locations, and for how long, is
// decision D22; the stand-in keeps them in memory state for development.
import type { CaseKind } from '../../../../src/core/api/types';
import { NotFoundError, ValidationError } from '../../../../src/core/shared';
import { UUID_RE } from '../../../../src/core/util/ids';
import { formatTime } from '../../../../src/core/util/time';
import { registerCommand } from '../commands';
import { registerAdmin, registerTick } from '../server';
import { afterServerLoads } from './deferred';
import type { StandInState } from '../state';
import { findCase } from '../views';
import { caseRecordType, notifyUser } from './alerts';

export interface StandInSafetyCheck {
  id: string;
  userId: string;
  caseKind: CaseKind;
  caseId: string;
  supervisorId: string | null;
  checkedInAt: string;
  expectedEndAt: string;
  checkedOutAt: string | null;
  locationConsent: boolean;
  overdueAlertedAt: string | null;
  version: number;
}

export interface StandInTrackPoint {
  time: string;
  latitude: number;
  longitude: number;
  accuracy: number | null;
}

export interface StandInEmergency {
  id: string;
  userId: string;
  activityId: string | null;
  called: string | null;
  supervisorId: string | null;
  raisedAt: string;
  points: StandInTrackPoint[];
}

const ISO_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const MAX_POINTS_PER_COMMAND = 500;

const checks = (s: StandInState) => (s.records['safety-check'] ??= {}) as Record<string, StandInSafetyCheck>;
const tracks = (s: StandInState) => (s.records['safety-location'] ??= {}) as Record<string, StandInTrackPoint[]>;
const emergencies = (s: StandInState) => (s.records['safety-emergency'] ??= {}) as Record<string, StandInEmergency>;

function requireIso(v: unknown, field: string): string {
  if (typeof v !== 'string' || !ISO_OFFSET.test(v) || Number.isNaN(Date.parse(v)))
    throw new ValidationError('The request is not valid.', [{ field, code: 'INVALID', message: 'Enter a date and time with its offset.' }]);
  return v;
}

function parsePoints(raw: unknown): StandInTrackPoint[] {
  if (!Array.isArray(raw) || raw.length > MAX_POINTS_PER_COMMAND)
    throw new ValidationError('The request is not valid.', [
      { field: 'points', code: 'INVALID', message: `Send at most ${MAX_POINTS_PER_COMMAND} points.` },
    ]);
  return raw.map((p, i) => {
    const o = (p ?? {}) as Record<string, unknown>;
    const lat = o['latitude'];
    const lon = o['longitude'];
    const acc = o['accuracy'];
    if (
      typeof lat !== 'number' ||
      lat < -90 ||
      lat > 90 ||
      typeof lon !== 'number' ||
      lon < -180 ||
      lon > 180 ||
      (acc !== null && (typeof acc !== 'number' || acc < 0))
    )
      throw new ValidationError('The request is not valid.', [
        { field: `points.${i}`, code: 'INVALID', message: 'A point needs a latitude, a longitude and an accuracy.' },
      ]);
    return { time: requireIso(o['time'], `points.${i}.time`), latitude: lat, longitude: lon, accuracy: acc as number | null };
  });
}

/** The supervisor of the user's cases: the one on most of the cases they work. */
function usualSupervisor(s: StandInState, userId: string): string | null {
  const n = new Map<string, number>();
  for (const c of s.cases) if (c.workerId === userId && c.supervisorId) n.set(c.supervisorId, (n.get(c.supervisorId) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

const displayName = (s: StandInState, id: string) => s.users.find((u) => u.id === id)?.displayName ?? 'A worker';

/** MOB-SAFE-01: once the expected end passes with no check-out, the supervisor is alerted, once. */
export function alertOverdue(s: StandInState, now: number): number {
  let n = 0;
  for (const c of Object.values(checks(s))) {
    if (c.checkedOutAt || c.overdueAlertedAt || Date.parse(c.expectedEndAt) > now || !c.supervisorId) continue;
    const kase = findCase(s, c.caseKind, c.caseId);
    notifyUser(
      s,
      c.supervisorId,
      {
        type: 'safety-overdue',
        typeLabel: 'Overdue check-out',
        priority: 'urgent',
        subject: 'Overdue visit check-out',
        body: `${displayName(s, c.userId)} has not checked out of a visit due to end at ${formatTime(Date.parse(c.expectedEndAt), s.timeZone)}.`,
        recordType: caseRecordType(c.caseKind),
        recordId: c.caseId,
        recordLabel: kase?.caseNumber ?? null,
        dueAt: c.expectedEndAt,
      },
      now,
    );
    c.overdueAlertedAt = new Date(now).toISOString();
    n += 1;
  }
  return n;
}

afterServerLoads(() => registerTick(alertOverdue));

registerCommand('safety.check-in', (ctx, env) => {
  const s = ctx.state;
  const id = env.recordId;
  if (!id || !UUID_RE.test(id)) throw new ValidationError('The check-in id is not valid.');
  if (checks(s)[id]) throw new ValidationError('A check-in with this id already exists.');
  const p = (env.payload ?? {}) as Record<string, unknown>;
  const caseKind = p['caseKind'];
  const caseId = p['caseId'];
  if ((caseKind !== 'cps' && caseKind !== 'service') || typeof caseId !== 'string')
    throw new ValidationError('The request is not valid.', [{ field: 'caseId', code: 'REQUIRED', message: 'Name the case of the visit.' }]);
  const c = findCase(s, caseKind, caseId);
  if (!c) throw new NotFoundError('Case not found.');
  const checkedInAt = requireIso(p['checkedInAt'], 'checkedInAt');
  const expectedEndAt = requireIso(p['expectedEndAt'], 'expectedEndAt');
  if (Date.parse(expectedEndAt) <= Date.parse(checkedInAt))
    throw new ValidationError('The request is not valid.', [
      { field: 'expectedEndAt', code: 'BEFORE_START', message: 'The expected end must be after the check-in.' },
    ]);
  checks(s)[id] = {
    id,
    userId: ctx.user.id,
    caseKind,
    caseId,
    supervisorId: c.supervisorId ?? usualSupervisor(s, ctx.user.id),
    checkedInAt,
    expectedEndAt,
    checkedOutAt: null,
    locationConsent: p['locationConsent'] === true,
    overdueAlertedAt: null,
    version: 0,
  };
  // Already overdue when it reaches CCWIS: the device's first connection (MOB-SAFE-01).
  alertOverdue(s, ctx.now);
  return { id, version: 0 };
});

registerCommand('safety.check-out', (ctx, env) => {
  const c = env.recordId ? checks(ctx.state)[env.recordId] : undefined;
  if (!c || c.userId !== ctx.user.id) throw new NotFoundError('Check-in not found.');
  const p = (env.payload ?? {}) as Record<string, unknown>;
  const checkedOutAt = requireIso(p['checkedOutAt'], 'checkedOutAt');
  if (Date.parse(checkedOutAt) < Date.parse(c.checkedInAt))
    throw new ValidationError('The request is not valid.', [
      { field: 'checkedOutAt', code: 'BEFORE_START', message: 'The check-out cannot be before the check-in.' },
    ]);
  if (!c.checkedOutAt) {
    c.checkedOutAt = checkedOutAt;
    c.version += 1;
  }
  return { id: c.id, version: c.version };
});

registerCommand('location.track', (ctx, env) => {
  const s = ctx.state;
  const p = (env.payload ?? {}) as Record<string, unknown>;
  const points = parsePoints(p['points']);
  if (p['reason'] === 'emergency') {
    // MOB-SAFE-02: alert the supervisor at once, the first time; later points follow the same alert.
    const id = env.recordId;
    if (!id || !UUID_RE.test(id) || p['emergencyId'] !== id) throw new ValidationError('The emergency id is not valid.');
    const activityId = typeof p['activityId'] === 'string' ? p['activityId'] : null;
    let e = emergencies(s)[id];
    if (!e) {
      const check = activityId ? checks(s)[activityId] : undefined;
      e = {
        id,
        userId: ctx.user.id,
        activityId,
        called: typeof p['called'] === 'string' ? p['called'] : null,
        supervisorId: check?.supervisorId ?? usualSupervisor(s, ctx.user.id),
        raisedAt: env.capturedAt,
        points: [],
      };
      emergencies(s)[id] = e;
      if (e.supervisorId)
        notifyUser(
          s,
          e.supervisorId,
          {
            type: 'safety-emergency',
            typeLabel: 'Emergency',
            priority: 'urgent',
            subject: 'Emergency alert',
            body: `${displayName(s, ctx.user.id)} used the emergency control in CCWIS Field.`,
            recordType: check ? caseRecordType(check.caseKind) : null,
            recordId: check?.caseId ?? null,
            recordLabel: check ? (findCase(s, check.caseKind, check.caseId)?.caseNumber ?? null) : null,
          },
          ctx.now,
        );
    }
    e.points.push(...points);
    return { id, version: e.points.length };
  }
  if (p['reason'] !== 'tracking')
    throw new ValidationError('The request is not valid.', [{ field: 'reason', code: 'INVALID', message: 'Say why the location is sent.' }]);
  const activityId = env.recordId;
  const check = activityId ? checks(s)[activityId] : undefined;
  if (!check || check.userId !== ctx.user.id || p['activityId'] !== activityId) throw new NotFoundError('Check-in not found.');
  // MOB-SEC-11: location only during a visit the worker consented for.
  if (!check.locationConsent)
    throw new ValidationError('Location is kept only for a visit the worker agreed to share.', [
      { field: 'points', code: 'NO_CONSENT', message: 'The worker did not agree to share their location for this visit.' },
    ]);
  const from = Date.parse(check.checkedInAt) - 60_000;
  const until = (check.checkedOutAt ? Date.parse(check.checkedOutAt) : ctx.now) + 60_000;
  const list = (tracks(s)[check.id] ??= []);
  for (const pt of points) if (Date.parse(pt.time) >= from && Date.parse(pt.time) <= until) list.push(pt);
  return { id: check.id, version: list.length };
});

// Development view of what C14 would show a supervisor (the viewers are decision D22): /__stand-in/safety/...
afterServerLoads(() =>
  registerAdmin((state, req) => {
    if (req.sub === '/safety/checks' && req.method === 'GET')
      return {
        status: 200,
        body: {
          checks: Object.values(checks(state)).map((c) => ({ ...c, points: tracks(state)[c.id] ?? [] })),
          emergencies: Object.values(emergencies(state)),
        },
      };
    return undefined;
  }),
);
