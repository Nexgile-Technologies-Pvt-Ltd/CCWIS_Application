import type { Sql } from '../driver';
import type { CaseKind, CommandEnvelope, CommandType, ApiErrorBody } from '../../api/types';

/**
 * The outbox: commands waiting to send (Spec, tech §6.2 and §6.5). A command is never deleted until
 * CCWIS confirms it ("Never lose work", tech §3.1); applied rows stay as the device's ledger.
 */
export type OutboxState = 'queued' | 'sending' | 'applied' | 'attention' | 'superseded';

/**
 * Priority across cases (Spec, tech §6.5; MOB-SYNC-06): safety events, then CPS contacts that may
 * meet the face-to-face timer, then other contacts and assessments, then diagrams and annotations,
 * then files, then record views and interface events. Lower sends first.
 */
export const PRIORITY = {
  safety: 0,
  cpsFaceToFace: 1,
  record: 2,
  diagram: 3,
  file: 4,
  audit: 5,
} as const;

export function priorityOf(type: CommandType, opts: { faceToFace?: boolean } = {}): number {
  switch (type) {
    case 'safety.check-in':
    case 'safety.check-out':
    case 'location.track':
      return PRIORITY.safety;
    case 'contact.record':
    case 'contact.update':
    case 'contact.revise':
      return opts.faceToFace ? PRIORITY.cpsFaceToFace : PRIORITY.record;
    case 'assessment.save':
    case 'assessment.submit':
    case 'esign.sign':
    case 'inspection.save':
      return PRIORITY.record;
    case 'body-diagram.save':
    case 'file.annotate':
      return PRIORITY.diagram;
    case 'file.attach':
    case 'file.complete':
      return PRIORITY.file;
    case 'record.viewed':
    case 'ui.event':
      return PRIORITY.audit;
  }
}

export interface OutboxItem {
  seq: number;
  commandId: string;
  type: CommandType;
  caseKind: CaseKind | null;
  caseId: string | null;
  recordId: string | null;
  dependsOn: string[];
  baseVersion: number | null;
  priority: number;
  payload: unknown;
  sizeBytes: number;
  capturedAt: string;
  clockOffsetMs: number;
  state: OutboxState;
  attempts: number;
  nextAttemptAt: string | null;
  lastError: ApiErrorBody | { code: string; message: string } | null;
  reason: string | null;
  result: unknown;
  correlationId: string | null;
  media: boolean;
  sendNow: boolean;
  createdAt: string;
  updatedAt: string;
}

interface Row {
  seq: number;
  command_id: string;
  type: CommandType;
  case_kind: CaseKind | null;
  case_id: string | null;
  record_id: string | null;
  depends_on: string;
  base_version: number | null;
  priority: number;
  payload: string;
  size_bytes: number;
  captured_at: string;
  clock_offset_ms: number;
  state: OutboxState;
  attempts: number;
  next_attempt_at: string | null;
  last_error: string | null;
  reason: string | null;
  result: string | null;
  correlation_id: string | null;
  media: number;
  send_now: number;
  created_at: string;
  updated_at: string;
}

const toItem = (r: Row): OutboxItem => ({
  seq: r.seq,
  commandId: r.command_id,
  type: r.type,
  caseKind: r.case_kind,
  caseId: r.case_id,
  recordId: r.record_id,
  dependsOn: JSON.parse(r.depends_on),
  baseVersion: r.base_version,
  priority: r.priority,
  payload: JSON.parse(r.payload),
  sizeBytes: r.size_bytes,
  capturedAt: r.captured_at,
  clockOffsetMs: r.clock_offset_ms,
  state: r.state,
  attempts: r.attempts,
  nextAttemptAt: r.next_attempt_at,
  lastError: r.last_error ? JSON.parse(r.last_error) : null,
  reason: r.reason,
  result: r.result ? JSON.parse(r.result) : null,
  correlationId: r.correlation_id,
  media: r.media === 1,
  sendNow: r.send_now === 1,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export interface NewCommand {
  commandId: string;
  type: CommandType;
  caseRef: { kind: CaseKind; id: string } | null;
  recordId: string | null;
  dependsOn?: readonly string[];
  baseVersion?: number | null;
  payload: unknown;
  capturedAt: string;
  clockOffsetMs: number;
  priority?: number;
  /** Photos, video and audio wait in low-bandwidth mode (MOB-ATT-08). */
  media?: boolean;
  now: string;
}

/** Adds a command; call inside the same transaction as the local change it carries (Spec, tech §4.2). */
export async function enqueue(db: Sql, c: NewCommand): Promise<number> {
  const payload = JSON.stringify(c.payload);
  const r = await db.run(
    `INSERT INTO outbox (command_id, type, case_kind, case_id, record_id, depends_on, base_version, priority, payload, size_bytes,
       captured_at, clock_offset_ms, state, media, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?)`,
    [
      c.commandId,
      c.type,
      c.caseRef?.kind ?? null,
      c.caseRef?.id ?? null,
      c.recordId,
      JSON.stringify(c.dependsOn ?? []),
      c.baseVersion ?? null,
      c.priority ?? priorityOf(c.type),
      payload,
      new TextEncoder().encode(payload).length,
      c.capturedAt,
      c.clockOffsetMs,
      c.media ? 1 : 0,
      c.now,
      c.now,
    ],
  );
  return r.lastInsertRowId;
}

export function toEnvelope(i: OutboxItem): CommandEnvelope {
  return {
    commandId: i.commandId,
    type: i.type,
    deviceSeq: i.seq,
    caseRef: i.caseKind && i.caseId ? { kind: i.caseKind, id: i.caseId } : null,
    recordId: i.recordId,
    dependsOn: i.dependsOn,
    baseVersion: i.baseVersion,
    capturedAt: i.capturedAt,
    deviceClockOffsetMs: i.clockOffsetMs,
    payload: i.payload,
  };
}

export async function getItem(db: Sql, commandId: string): Promise<OutboxItem | null> {
  const r = await db.get<Row>('SELECT * FROM outbox WHERE command_id = ?', [commandId]);
  return r ? toItem(r) : null;
}

export async function listByState(db: Sql, states: readonly OutboxState[]): Promise<OutboxItem[]> {
  const rows = await db.all<Row>(`SELECT * FROM outbox WHERE state IN (${states.map(() => '?').join(',')}) ORDER BY seq`, states);
  return rows.map(toItem);
}

export async function listAll(db: Sql, limit = 500): Promise<OutboxItem[]> {
  const rows = await db.all<Row>('SELECT * FROM outbox ORDER BY seq DESC LIMIT ?', [limit]);
  return rows.map(toItem);
}

// An assessment submission can have a separate save command. Show the submit entry unless its
// prerequisite save needs attention, in which case the save is the entry the worker can act on.
const WORK_ITEM = `NOT (
  (item.type = 'assessment.save' AND item.state IN ('queued', 'sending', 'applied') AND EXISTS (
    SELECT 1 FROM outbox AS submission
    WHERE submission.case_kind = item.case_kind AND submission.case_id = item.case_id
      AND submission.record_id = item.record_id AND submission.type = 'assessment.submit'
      AND (submission.state IN ('queued', 'sending')
        OR (item.state = 'applied' AND submission.state IN ('attention', 'applied')))
      AND EXISTS (SELECT 1 FROM json_each(submission.depends_on) AS dependency WHERE dependency.value = item.command_id)
  ))
  OR
  (item.type = 'assessment.submit' AND item.state IN ('queued', 'sending') AND EXISTS (
    SELECT 1 FROM json_each(item.depends_on) AS dependency
    JOIN outbox AS save ON save.command_id = dependency.value
    WHERE save.record_id = item.record_id AND save.type = 'assessment.save' AND save.state = 'attention'
  ))
)`;

export async function listWorkItems(db: Sql, limit = 500): Promise<OutboxItem[]> {
  const rows = await db.all<Row>(`SELECT item.* FROM outbox AS item WHERE ${WORK_ITEM} ORDER BY item.seq DESC LIMIT ?`, [limit]);
  return rows.map(toItem);
}

export async function listForRecord(db: Sql, recordId: string): Promise<OutboxItem[]> {
  const rows = await db.all<Row>('SELECT * FROM outbox WHERE record_id = ? ORDER BY seq', [recordId]);
  return rows.map(toItem);
}

export async function markSending(db: Sql, seqs: readonly number[], correlationId: string, now: string): Promise<void> {
  if (!seqs.length) return;
  await db.run(
    `UPDATE outbox SET state = 'sending', correlation_id = ?, updated_at = ? WHERE seq IN (${seqs.map(() => '?').join(',')})`,
    [correlationId, now, ...seqs],
  );
}

export async function markApplied(db: Sql, commandId: string, result: unknown, now: string): Promise<void> {
  await db.run(`UPDATE outbox SET state = 'applied', result = ?, last_error = NULL, updated_at = ? WHERE command_id = ?`, [
    JSON.stringify(result),
    now,
    commandId,
  ]);
}

export async function markAttention(
  db: Sql,
  commandId: string,
  error: unknown,
  reason: string | null,
  now: string,
): Promise<void> {
  await db.run(`UPDATE outbox SET state = 'attention', last_error = ?, reason = ?, attempts = attempts + 1, updated_at = ? WHERE command_id = ?`, [
    JSON.stringify(error),
    reason,
    now,
    commandId,
  ]);
}

/** Back to the queue: after a network failure (attempt counted) or a dependency-pending answer (not counted). */
export async function markRetry(
  db: Sql,
  commandId: string,
  nextAttemptAt: string | null,
  now: string,
  opts: { countAttempt: boolean; error?: unknown },
): Promise<void> {
  await db.run(
    `UPDATE outbox SET state = 'queued', next_attempt_at = ?, attempts = attempts + ?, last_error = COALESCE(?, last_error), updated_at = ? WHERE command_id = ?`,
    [nextAttemptAt, opts.countAttempt ? 1 : 0, opts.error ? JSON.stringify(opts.error) : null, now, commandId],
  );
}

/** A fixed item is sent as a new command; the refused one is kept, superseded (Spec, tech §6.5). */
export async function markSuperseded(db: Sql, commandId: string, now: string): Promise<void> {
  await db.run(`UPDATE outbox SET state = 'superseded', updated_at = ? WHERE command_id = ?`, [now, commandId]);
}

/** After an app restart, nothing is left half-sent: sending items go back to the queue (MOB-SYNC-04). */
export async function recoverInterrupted(db: Sql, now: string): Promise<number> {
  const r = await db.run(`UPDATE outbox SET state = 'queued', updated_at = ? WHERE state = 'sending'`, [now]);
  return r.changes;
}

export async function setSendNow(db: Sql, commandIds: readonly string[] | 'all-media', now: string): Promise<void> {
  if (commandIds === 'all-media') {
    await db.run(`UPDATE outbox SET send_now = 1, updated_at = ? WHERE media = 1 AND state = 'queued'`, [now]);
    return;
  }
  for (const id of commandIds) await db.run(`UPDATE outbox SET send_now = 1, updated_at = ? WHERE command_id = ?`, [now, id]);
}

export interface OutboxCounts {
  unsent: number;
  queued: number;
  sending: number;
  attention: number;
  held: number;
  oldestUnsentAt: string | null;
}

/** Counts actual commands. Audit events are excluded from worker progress. */
export function counts(db: Sql, lowBandwidth = false): Promise<OutboxCounts> {
  return countRows(db, lowBandwidth, false);
}

/** Counts the items shown to the worker in Sync. */
export function workItemCounts(db: Sql, lowBandwidth = false): Promise<OutboxCounts> {
  return countRows(db, lowBandwidth, true);
}

export function workItemsByCase(db: Sql): Promise<{ case_kind: CaseKind; case_id: string; n: number }[]> {
  return db.all(
    `SELECT case_kind, case_id, COUNT(*) AS n FROM outbox AS item
     WHERE state IN ('queued', 'sending', 'attention') AND case_id IS NOT NULL
       AND type NOT IN ('record.viewed', 'ui.event') AND ${WORK_ITEM}
     GROUP BY case_kind, case_id`,
  );
}

async function countRows(db: Sql, lowBandwidth: boolean, groupSubmissions: boolean): Promise<OutboxCounts> {
  const rows = await db.all<{ state: OutboxState; n: number; media_waiting: number; oldest: string | null }>(
    `SELECT state, COUNT(*) AS n, SUM(CASE WHEN media = 1 AND send_now = 0 THEN 1 ELSE 0 END) AS media_waiting, MIN(created_at) AS oldest
     FROM outbox AS item WHERE state IN ('queued', 'sending', 'attention') AND type NOT IN ('record.viewed', 'ui.event')
     ${groupSubmissions ? `AND ${WORK_ITEM}` : ''} GROUP BY state`,
  );
  const by = Object.fromEntries(rows.map((r) => [r.state, r])) as Record<string, (typeof rows)[number] | undefined>;
  const queued = by.queued?.n ?? 0;
  const sending = by.sending?.n ?? 0;
  const attention = by.attention?.n ?? 0;
  const oldest = rows.map((r) => r.oldest).filter((x): x is string => !!x).sort()[0] ?? null;
  return {
    unsent: queued + sending + attention,
    queued,
    sending,
    attention,
    held: lowBandwidth ? (by.queued?.media_waiting ?? 0) : 0,
    oldestUnsentAt: oldest,
  };
}

/** Any unsent work at all, including audit events (used before erasing a user's data, MOB-AUTH-06). */
export async function hasUnsent(db: Sql): Promise<boolean> {
  const r = await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM outbox WHERE state IN ('queued', 'sending', 'attention')`);
  return (r?.n ?? 0) > 0;
}

/** Every unsent command, audit events included: sign-out and a user change wait for all of them (MOB-AUTH-05, -06). */
export async function allUnsentCount(db: Sql): Promise<number> {
  const r = await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM outbox WHERE state IN ('queued', 'sending', 'attention')`);
  return r?.n ?? 0;
}

export type CaseUnsentCheck = (db: Sql, kind: CaseKind, id: string) => Promise<boolean>;
const caseUnsentChecks: CaseUnsentCheck[] = [];

/** Features with unsent work outside the outbox (files still uploading) add a check (features/registry.ts). */
export function registerCaseUnsentCheck(check: CaseUnsentCheck): void {
  if (!caseUnsentChecks.includes(check)) caseUnsentChecks.push(check);
}

/** Whether a case still has work to send; a case leaving the device waits for it (MOB-BRF-05). */
export async function caseHasUnsent(db: Sql, kind: CaseKind, id: string): Promise<boolean> {
  const r = await db.get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM outbox WHERE case_kind = ? AND case_id = ? AND state IN ('queued', 'sending', 'attention')`,
    [kind, id],
  );
  if ((r?.n ?? 0) > 0) return true;
  for (const check of caseUnsentChecks) if (await check(db, kind, id)) return true;
  return false;
}
