import type { Sql } from '../driver';
import type { CaseKind, ContactNote } from '../../api/types';
import type { ContactDraft } from '../../domain/contact-note-rules';
import type { ErrorDetail } from '../../shared';

/** Contact notes from draft to synced (Spec, tech §4.3 `contact`; MOB-VIS-03, MOB-VIS-07, MOB-SYNC-03). */
export type ContactState = 'draft' | 'queued' | 'sending' | 'synced' | 'attention';

export interface ContactRecord {
  id: string;
  caseKind: CaseKind;
  caseId: string;
  origin: 'device' | 'server';
  state: ContactState;
  draft: ContactDraft | null;
  base: ContactNote | null;
  server: ContactNote | null;
  version: number | null;
  contactNumber: string | null;
  occurredAt: string | null;
  capturedAt: string | null;
  capturedDeviceAt: string | null;
  submittedAt: string | null;
  syncedAt: string | null;
  updatedAt: string;
  errors: ErrorDetail[] | null;
}

interface Row {
  id: string;
  case_kind: CaseKind;
  case_id: string;
  origin: 'device' | 'server';
  state: ContactState;
  draft: string | null;
  base: string | null;
  server: string | null;
  version: number | null;
  contact_number: string | null;
  occurred_at: string | null;
  captured_at: string | null;
  captured_device_at: string | null;
  submitted_at: string | null;
  synced_at: string | null;
  updated_at: string;
  errors: string | null;
}

const toRecord = (r: Row): ContactRecord => ({
  id: r.id,
  caseKind: r.case_kind,
  caseId: r.case_id,
  origin: r.origin,
  state: r.state,
  draft: r.draft ? JSON.parse(r.draft) : null,
  base: r.base ? JSON.parse(r.base) : null,
  server: r.server ? JSON.parse(r.server) : null,
  version: r.version,
  contactNumber: r.contact_number,
  occurredAt: r.occurred_at,
  capturedAt: r.captured_at,
  capturedDeviceAt: r.captured_device_at,
  submittedAt: r.submitted_at,
  syncedAt: r.synced_at,
  updatedAt: r.updated_at,
  errors: r.errors ? JSON.parse(r.errors) : null,
});

export async function getContact(db: Sql, id: string): Promise<ContactRecord | null> {
  const r = await db.get<Row>('SELECT * FROM contact WHERE id = ?', [id]);
  return r ? toRecord(r) : null;
}

/** Notes of a case: pinned first, then newest first (MOB-SUM-03). Drafts and unsent work included. */
export async function listContacts(db: Sql, kind: CaseKind, caseId: string): Promise<ContactRecord[]> {
  const rows = await db.all<Row>('SELECT * FROM contact WHERE case_kind = ? AND case_id = ?', [kind, caseId]);
  const out = rows.map(toRecord);
  return out.sort((a, b) => {
    const pa = a.server?.pinned ? 1 : 0;
    const pb = b.server?.pinned ? 1 : 0;
    if (pa !== pb) return pb - pa;
    return (b.occurredAt ?? b.updatedAt).localeCompare(a.occurredAt ?? a.updatedAt);
  });
}

export async function listUnsentContacts(db: Sql): Promise<ContactRecord[]> {
  const rows = await db.all<Row>(`SELECT * FROM contact WHERE state <> 'synced' ORDER BY updated_at DESC`);
  return rows.map(toRecord);
}

/** MOB-VIS-03: every change to a draft is written at once. */
export async function saveDraft(
  db: Sql,
  c: { id: string; caseKind: CaseKind; caseId: string; draft: ContactDraft; now: string; nowDevice: string },
): Promise<void> {
  await db.run(
    `INSERT INTO contact (id, case_kind, case_id, origin, state, draft, occurred_at, captured_at, captured_device_at, updated_at)
     VALUES (?, ?, ?, 'device', 'draft', ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET draft = excluded.draft, occurred_at = excluded.occurred_at, updated_at = excluded.updated_at`,
    [c.id, c.caseKind, c.caseId, JSON.stringify(c.draft), c.draft.occurredAt, c.now, c.nowDevice, c.now],
  );
}

export async function setContactState(
  db: Sql,
  id: string,
  state: ContactState,
  now: string,
  extra: { submittedAt?: string; errors?: ErrorDetail[] | null } = {},
): Promise<void> {
  await db.run(
    `UPDATE contact SET state = ?, updated_at = ?, submitted_at = COALESCE(?, submitted_at), errors = ? WHERE id = ?`,
    [state, now, extra.submittedAt ?? null, extra.errors ? JSON.stringify(extra.errors) : null, id],
  );
}

/** CCWIS applied the note: keep its id, number and version (MOB-SYNC-03 "with its CCWIS ID"). */
export async function markContactApplied(
  db: Sql,
  id: string,
  rec: { version: number; contactNumber?: string | undefined },
  now: string,
): Promise<void> {
  await db.run(
    `UPDATE contact SET state = 'synced', version = ?, contact_number = COALESCE(?, contact_number), synced_at = ?, updated_at = ?, errors = NULL WHERE id = ?`,
    [rec.version, rec.contactNumber ?? null, now, now, id],
  );
}

/**
 * A note from CCWIS. A note with device work still pending keeps its draft; the server copy is
 * stored beside it so a conflict can be compared field by field (Spec, tech §7).
 */
export async function upsertServerContact(db: Sql, n: ContactNote, kind: CaseKind, caseId: string, now: string): Promise<void> {
  const existing = await getContact(db, n.id);
  if (!existing) {
    await db.run(
      `INSERT INTO contact (id, case_kind, case_id, origin, state, server, version, contact_number, occurred_at, synced_at, updated_at)
       VALUES (?, ?, ?, 'server', 'synced', ?, ?, ?, ?, ?, ?)`,
      [n.id, kind, caseId, JSON.stringify(n), n.version, n.contactId, n.occurredAt, now, now],
    );
    return;
  }
  if (existing.state === 'synced') {
    await db.run(
      `UPDATE contact SET server = ?, version = ?, contact_number = ?, occurred_at = ?, draft = NULL, updated_at = ? WHERE id = ?`,
      [JSON.stringify(n), n.version, n.contactId, n.occurredAt, now, n.id],
    );
  } else {
    await db.run(`UPDATE contact SET server = ?, contact_number = COALESCE(contact_number, ?) WHERE id = ?`, [
      JSON.stringify(n),
      n.contactId,
      n.id,
    ]);
  }
}

export async function deleteContact(db: Sql, id: string): Promise<void> {
  await db.run('DELETE FROM contact WHERE id = ?', [id]);
}

/**
 * Versions of the CCWIS copies the device holds. A note the device sent is listed only once its CCWIS
 * copy has arrived, so the next pull brings that copy (author, contact ID, edit window).
 */
export async function heldContactVersions(db: Sql): Promise<{ id: string; version: number }[]> {
  return db.all(`SELECT id, CAST(json_extract(server, '$.version') AS INTEGER) AS version FROM contact WHERE server IS NOT NULL`);
}

/** Synced notes older than the history window are removed; unsynced work never is (Spec, tech §5.4). */
export async function pruneHistory(db: Sql, olderThanIso: string): Promise<number> {
  // julianday() reads the offset in each stored time, so zoned and UTC times compare correctly.
  const r = await db.run(`DELETE FROM contact WHERE state = 'synced' AND julianday(occurred_at) < julianday(?)`, [olderThanIso]);
  return r.changes;
}

/** Opens a synced note for a correction inside the edit window: the CCWIS copy becomes the merge base. */
export async function beginCorrection(db: Sql, id: string, draft: ContactDraft, now: string): Promise<void> {
  await db.run(`UPDATE contact SET draft = ?, base = server, state = 'draft', updated_at = ? WHERE id = ?`, [JSON.stringify(draft), now, id]);
}

export async function updateDraftOnly(db: Sql, id: string, draft: ContactDraft, now: string): Promise<void> {
  await db.run(`UPDATE contact SET draft = ?, occurred_at = COALESCE(?, occurred_at), updated_at = ? WHERE id = ?`, [JSON.stringify(draft), draft.occurredAt, now, id]);
}
