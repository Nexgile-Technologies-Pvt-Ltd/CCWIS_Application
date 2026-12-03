import type { Sql } from '../driver';
import type {
  ApprovalRow,
  BriefcaseCase,
  CaseKind,
  ContactNote,
  NotificationRow,
  ReferenceTable,
} from '../../api/types';

/** Briefcase: cases, people, code tables, form definitions, approvals and notifications (MOB-BRF-01..05). */

export interface CaseRow {
  kind: CaseKind;
  id: string;
  version: number;
  case_number: string;
  label: string;
  status: string;
  payload: string;
  refreshed_at: string;
  expires_at: string;
  added_by_worker: number;
  removal_pending: string | null;
}

export interface StoredCase {
  kind: CaseKind;
  id: string;
  version: number;
  refreshedAt: string;
  expiresAt: string;
  addedByWorker: boolean;
  removalPending: string | null;
  data: BriefcaseCase;
}

const toCase = (r: CaseRow): StoredCase => ({
  kind: r.kind,
  id: r.id,
  version: r.version,
  refreshedAt: r.refreshed_at,
  expiresAt: r.expires_at,
  addedByWorker: r.added_by_worker === 1,
  removalPending: r.removal_pending,
  data: JSON.parse(r.payload) as BriefcaseCase,
});

function searchText(c: BriefcaseCase): string {
  const names = c.people
    .map((p) => (p.person ? `${p.person.givenName} ${p.person.familyName} ${p.person.familyName}, ${p.person.givenName}` : ''))
    .join(' ');
  return `${c.caseNumber} ${c.caseLabel} ${names}`.toLowerCase();
}

/** Stores a case and its people. Server contacts are written by contacts.ts (drafts are never overwritten). */
export async function upsertCase(db: Sql, c: BriefcaseCase, now: string, addedByWorker = false): Promise<void> {
  const { contacts: _contacts, ...rest } = c;
  const payload = JSON.stringify({ ...rest, contacts: [] });
  await db.run(
    `INSERT INTO case_record (kind, id, version, case_number, label, status, search_text, payload, refreshed_at, expires_at, added_by_worker)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(kind, id) DO UPDATE SET version = excluded.version, case_number = excluded.case_number,
       label = excluded.label, status = excluded.status, search_text = excluded.search_text, payload = excluded.payload,
       refreshed_at = excluded.refreshed_at, expires_at = excluded.expires_at, removal_pending = NULL,
       added_by_worker = MAX(case_record.added_by_worker, excluded.added_by_worker)`,
    [c.kind, c.id, c.version, c.caseNumber, c.caseLabel, c.status, searchText(c), payload, now, c.expiresAt, addedByWorker ? 1 : 0],
  );
  await db.run('DELETE FROM case_person WHERE case_kind = ? AND case_id = ?', [c.kind, c.id]);
  for (const p of c.people) {
    await db.run('INSERT OR REPLACE INTO case_person (case_kind, case_id, person_id, roles) VALUES (?, ?, ?, ?)', [
      c.kind,
      c.id,
      p.personId,
      JSON.stringify(p.roles),
    ]);
    if (p.person) {
      const text = `${p.person.givenName} ${p.person.familyName} ${p.person.personNumber}`.toLowerCase();
      await db.run('INSERT OR REPLACE INTO person (id, payload, search_text) VALUES (?, ?, ?)', [
        p.personId,
        JSON.stringify(p),
        text,
      ]);
    }
  }
}

export async function listCases(db: Sql): Promise<StoredCase[]> {
  const rows = await db.all<CaseRow>('SELECT * FROM case_record ORDER BY case_number');
  return rows.map(toCase);
}

export async function getCase(db: Sql, kind: CaseKind, id: string): Promise<StoredCase | null> {
  const r = await db.get<CaseRow>('SELECT * FROM case_record WHERE kind = ? AND id = ?', [kind, id]);
  return r ? toCase(r) : null;
}

/** MOB-CASE-03: offline search of the cases on the device by name or case number. */
export async function searchCases(db: Sql, query: string): Promise<StoredCase[]> {
  const q = query.trim().toLowerCase();
  if (!q) return listCases(db);
  const terms = q.split(/\s+/);
  const where = terms.map(() => 'search_text LIKE ?').join(' AND ');
  const rows = await db.all<CaseRow>(`SELECT * FROM case_record WHERE ${where} ORDER BY case_number`, terms.map((t) => `%${t}%`));
  return rows.map(toCase);
}

export async function heldCaseVersions(db: Sql): Promise<{ kind: CaseKind; id: string; version: number }[]> {
  return db.all('SELECT kind, id, version FROM case_record');
}

/** Marks a case for removal; it is deleted once its unsynced work has gone (MOB-BRF-05). */
export async function markCaseForRemoval(db: Sql, kind: CaseKind, id: string, reason: string): Promise<void> {
  await db.run('UPDATE case_record SET removal_pending = ? WHERE kind = ? AND id = ?', [reason, kind, id]);
}

/** Deletes a case and everything the device holds for it, except work not yet sent. */
export async function deleteCase(db: Sql, kind: CaseKind, id: string): Promise<void> {
  await db.run('DELETE FROM case_record WHERE kind = ? AND id = ?', [kind, id]);
  await db.run('DELETE FROM case_person WHERE case_kind = ? AND case_id = ?', [kind, id]);
  await db.run(`DELETE FROM contact WHERE case_kind = ? AND case_id = ? AND state = 'synced'`, [kind, id]);
  await db.run(
    `DELETE FROM person WHERE id NOT IN (SELECT person_id FROM case_person)`,
  );
}

export async function getPerson(db: Sql, id: string): Promise<BriefcaseCase['people'][number] | null> {
  const r = await db.get<{ payload: string }>('SELECT payload FROM person WHERE id = ?', [id]);
  return r ? JSON.parse(r.payload) : null;
}

export async function casesOfPerson(db: Sql, personId: string): Promise<{ kind: CaseKind; id: string; roles: string[] }[]> {
  const rows = await db.all<{ case_kind: CaseKind; case_id: string; roles: string }>(
    'SELECT case_kind, case_id, roles FROM case_person WHERE person_id = ?',
    [personId],
  );
  return rows.map((r) => ({ kind: r.case_kind, id: r.case_id, roles: JSON.parse(r.roles) }));
}

// Reference data (code tables) with versions (MOB-BRF-04).
export async function upsertRefData(db: Sql, t: ReferenceTable, now: string): Promise<void> {
  await db.run(
    `INSERT INTO ref_data (key, version, values_json, fetched_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET version = excluded.version, values_json = excluded.values_json, fetched_at = excluded.fetched_at`,
    [t.key, t.version, JSON.stringify(t.values), now],
  );
}

export async function getRefData(db: Sql, key: string): Promise<ReferenceTable | null> {
  const r = await db.get<{ key: string; version: number; values_json: string }>('SELECT * FROM ref_data WHERE key = ?', [key]);
  return r ? { key: r.key, version: r.version, values: JSON.parse(r.values_json) } : null;
}

export async function heldRefVersions(db: Sql): Promise<{ key: string; version: number }[]> {
  return db.all('SELECT key, version FROM ref_data');
}

export async function upsertForm(db: Sql, f: { key: string; version: number; definition: unknown }, now: string): Promise<void> {
  await db.run(
    `INSERT INTO form_definition (key, version, definition, fetched_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET version = excluded.version, definition = excluded.definition, fetched_at = excluded.fetched_at`,
    [f.key, f.version, JSON.stringify(f.definition), now],
  );
}

export async function getForm<T = unknown>(db: Sql, key: string): Promise<{ key: string; version: number; definition: T } | null> {
  const r = await db.get<{ key: string; version: number; definition: string }>('SELECT * FROM form_definition WHERE key = ?', [key]);
  return r ? { key: r.key, version: r.version, definition: JSON.parse(r.definition) as T } : null;
}

export async function listForms(db: Sql): Promise<{ key: string; version: number }[]> {
  return db.all('SELECT key, version FROM form_definition ORDER BY key');
}

// Approval inbox, read-only offline (MOB-APPR-01).
export async function replaceApprovals(db: Sql, rows: readonly ApprovalRow[]): Promise<void> {
  await db.run('DELETE FROM approval_item');
  for (const a of rows) {
    await db.run('INSERT INTO approval_item (id, version, kind, urgent, submitted_at, payload) VALUES (?, ?, ?, ?, ?, ?)', [
      a.id,
      a.version,
      a.kind,
      a.within ? 1 : 0,
      a.submittedAt,
      JSON.stringify(a),
    ]);
  }
}

export async function listApprovals(db: Sql): Promise<ApprovalRow[]> {
  const rows = await db.all<{ payload: string }>('SELECT payload FROM approval_item ORDER BY urgent DESC, submitted_at');
  return rows.map((r) => JSON.parse(r.payload));
}

export async function getApproval(db: Sql, id: string): Promise<ApprovalRow | null> {
  const r = await db.get<{ payload: string }>('SELECT payload FROM approval_item WHERE id = ?', [id]);
  return r ? JSON.parse(r.payload) : null;
}

export async function removeApproval(db: Sql, id: string): Promise<void> {
  await db.run('DELETE FROM approval_item WHERE id = ?', [id]);
}

// CCWIS notifications, refreshed at each sync (MOB-NOTE-01).
export async function replaceNotifications(db: Sql, rows: readonly NotificationRow[]): Promise<void> {
  const read = new Set((await db.all<{ id: string }>('SELECT id FROM notification WHERE read = 1')).map((r) => r.id));
  await db.run('DELETE FROM notification');
  for (const n of rows) {
    await db.run('INSERT INTO notification (id, created_at, read, payload) VALUES (?, ?, ?, ?)', [
      n.id,
      n.receivedAt,
      n.read || read.has(n.id) ? 1 : 0,
      JSON.stringify(n),
    ]);
  }
}

export async function listNotifications(db: Sql): Promise<(NotificationRow & { read: boolean })[]> {
  const rows = await db.all<{ payload: string; read: number }>('SELECT payload, read FROM notification ORDER BY created_at DESC');
  return rows.map((r) => ({ ...(JSON.parse(r.payload) as NotificationRow), read: r.read === 1 }));
}

export async function markNotificationRead(db: Sql, id: string): Promise<void> {
  await db.run('UPDATE notification SET read = 1 WHERE id = ?', [id]);
}

export type { ContactNote };
