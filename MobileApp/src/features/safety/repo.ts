import type { Sql } from '@/core/db/driver';
import type { Migration } from '@/core/db/schema';
import type { CaseKind } from '@/core/api/types';

/**
 * The safety feature's tables (Spec, tech §4.3): safety_check (visit check-in and expected
 * check-out, MA14 f) and location_point (location only while a field activity is in progress and
 * the worker has consented, MA15, TA676) come from the core model; this feature adds the reminder
 * id, indexes and the emergency record (MOB-SAFE-02).
 */
export const SAFETY_MIGRATIONS: readonly Migration[] = [
  {
    id: 'safety-001',
    name: 'safety: reminder id, emergency record, indexes',
    sql: `
ALTER TABLE safety_check ADD COLUMN reminder_id TEXT;
ALTER TABLE safety_check ADD COLUMN checked_in_device_at TEXT;
CREATE INDEX safety_check_state ON safety_check (state, checked_in_at);
CREATE INDEX location_point_activity ON location_point (activity_id, sent, id);

-- MOB-SAFE-02: each use of the emergency control. Its location goes to CCWIS as location.track
-- commands whose record id is this id; the outbox is the ledger of what was sent.
CREATE TABLE safety_emergency (
  id TEXT PRIMARY KEY,
  activity_id TEXT,
  called TEXT,
  raised_at TEXT NOT NULL,
  raised_device_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`,
  },
];

export type CheckState = 'open' | 'closed';

export interface SafetyCheck {
  id: string;
  caseKind: CaseKind | null;
  caseId: string | null;
  checkedInAt: string;
  checkedInDeviceAt: string | null;
  expectedEndAt: string;
  checkedOutAt: string | null;
  state: CheckState;
  locationConsent: boolean;
  reminderId: string | null;
  updatedAt: string;
}

interface CheckRow {
  id: string;
  case_kind: CaseKind | null;
  case_id: string | null;
  checked_in_at: string;
  checked_in_device_at: string | null;
  expected_end_at: string;
  checked_out_at: string | null;
  state: CheckState;
  location_consent: number;
  reminder_id: string | null;
  updated_at: string;
}

const toCheck = (r: CheckRow): SafetyCheck => ({
  id: r.id,
  caseKind: r.case_kind,
  caseId: r.case_id,
  checkedInAt: r.checked_in_at,
  checkedInDeviceAt: r.checked_in_device_at,
  expectedEndAt: r.expected_end_at,
  checkedOutAt: r.checked_out_at,
  state: r.state,
  locationConsent: r.location_consent === 1,
  reminderId: r.reminder_id,
  updatedAt: r.updated_at,
});

export async function insertCheck(db: Sql, c: Omit<SafetyCheck, 'checkedOutAt' | 'state' | 'reminderId'>): Promise<void> {
  await db.run(
    `INSERT INTO safety_check (id, case_kind, case_id, checked_in_at, checked_in_device_at, expected_end_at, checked_out_at, state,
       location_consent, reminder_id, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL, 'open', ?, NULL, ?)`,
    [c.id, c.caseKind, c.caseId, c.checkedInAt, c.checkedInDeviceAt, c.expectedEndAt, c.locationConsent ? 1 : 0, c.updatedAt],
  );
}

export async function getCheck(db: Sql, id: string): Promise<SafetyCheck | null> {
  const r = await db.get<CheckRow>('SELECT * FROM safety_check WHERE id = ?', [id]);
  return r ? toCheck(r) : null;
}

/** The visit the worker is checked in to, if any (one at a time). */
export async function openCheck(db: Sql): Promise<SafetyCheck | null> {
  const r = await db.get<CheckRow>(`SELECT * FROM safety_check WHERE state = 'open' ORDER BY checked_in_at DESC LIMIT 1`);
  return r ? toCheck(r) : null;
}

export async function listChecks(db: Sql, limit = 50): Promise<SafetyCheck[]> {
  const rows = await db.all<CheckRow>('SELECT * FROM safety_check ORDER BY checked_in_at DESC LIMIT ?', [limit]);
  return rows.map(toCheck);
}

export async function closeCheck(db: Sql, id: string, checkedOutAt: string, now: string): Promise<void> {
  await db.run(`UPDATE safety_check SET state = 'closed', checked_out_at = ?, updated_at = ? WHERE id = ? AND state = 'open'`, [
    checkedOutAt,
    now,
    id,
  ]);
}

export async function setReminderId(db: Sql, id: string, reminderId: string | null): Promise<void> {
  await db.run('UPDATE safety_check SET reminder_id = ? WHERE id = ?', [reminderId, id]);
}

// ----- location points (MOB-SAFE-03) ---------------------------------------------------------------

export interface LocationPoint {
  id: number;
  activityId: string;
  time: string;
  latitude: number;
  longitude: number;
  accuracy: number | null;
  sent: boolean;
}

interface PointRow {
  id: number;
  activity_id: string;
  time: string;
  latitude: number;
  longitude: number;
  accuracy: number | null;
  sent: number;
}

const toPoint = (r: PointRow): LocationPoint => ({
  id: r.id,
  activityId: r.activity_id,
  time: r.time,
  latitude: r.latitude,
  longitude: r.longitude,
  accuracy: r.accuracy,
  sent: r.sent === 1,
});

export async function insertPoint(db: Sql, p: Omit<LocationPoint, 'id' | 'sent'>): Promise<void> {
  await db.run('INSERT INTO location_point (activity_id, time, latitude, longitude, accuracy, sent) VALUES (?, ?, ?, ?, ?, 0)', [
    p.activityId,
    p.time,
    p.latitude,
    p.longitude,
    p.accuracy,
  ]);
}

export async function unsentPoints(db: Sql, activityId: string): Promise<LocationPoint[]> {
  const rows = await db.all<PointRow>('SELECT * FROM location_point WHERE activity_id = ? AND sent = 0 ORDER BY id', [activityId]);
  return rows.map(toPoint);
}

export async function pointsOf(db: Sql, activityId: string): Promise<LocationPoint[]> {
  const rows = await db.all<PointRow>('SELECT * FROM location_point WHERE activity_id = ? ORDER BY id', [activityId]);
  return rows.map(toPoint);
}

export async function markPointsQueued(db: Sql, ids: readonly number[]): Promise<void> {
  if (!ids.length) return;
  await db.run(`UPDATE location_point SET sent = 1 WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
}

/** After CCWIS holds the points, the device keeps none of them (minimum necessary, tech §3.1). */
export async function deleteQueuedPoints(db: Sql, activityId: string, times: readonly string[]): Promise<void> {
  if (!times.length) return;
  await db.run(
    `DELETE FROM location_point WHERE activity_id = ? AND sent = 1 AND time IN (${times.map(() => '?').join(',')})`,
    [activityId, ...times],
  );
}

// ----- emergencies (MOB-SAFE-02) -------------------------------------------------------------------

export type EmergencyCall = '911' | 'supervisor';

export interface Emergency {
  id: string;
  activityId: string | null;
  called: EmergencyCall | null;
  raisedAt: string;
  raisedDeviceAt: string;
  updatedAt: string;
}

interface EmergencyRow {
  id: string;
  activity_id: string | null;
  called: EmergencyCall | null;
  raised_at: string;
  raised_device_at: string;
  updated_at: string;
}

const toEmergency = (r: EmergencyRow): Emergency => ({
  id: r.id,
  activityId: r.activity_id,
  called: r.called,
  raisedAt: r.raised_at,
  raisedDeviceAt: r.raised_device_at,
  updatedAt: r.updated_at,
});

export async function insertEmergency(db: Sql, e: Emergency): Promise<void> {
  await db.run(
    'INSERT INTO safety_emergency (id, activity_id, called, raised_at, raised_device_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    [e.id, e.activityId, e.called, e.raisedAt, e.raisedDeviceAt, e.updatedAt],
  );
}

export async function getEmergency(db: Sql, id: string): Promise<Emergency | null> {
  const r = await db.get<EmergencyRow>('SELECT * FROM safety_emergency WHERE id = ?', [id]);
  return r ? toEmergency(r) : null;
}

export async function listEmergencies(db: Sql, limit = 20): Promise<Emergency[]> {
  const rows = await db.all<EmergencyRow>('SELECT * FROM safety_emergency ORDER BY raised_at DESC LIMIT ?', [limit]);
  return rows.map(toEmergency);
}
