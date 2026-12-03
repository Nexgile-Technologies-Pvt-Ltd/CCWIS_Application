import type { Sql } from '@/core/db/driver';
import type { Migration } from '@/core/db/schema';
import type { CaseKind } from '@/core/api/types';
import type { ErrorDetail } from '@/core/shared';
import type { BodyDiagram, BodyMarker, DiagramState } from './model';

/**
 * Diagrams and markers on the device (tech §4.3 body_diagram, body_marker; §11.2). core-001 created
 * both tables; body-001 adds what the device needs to track a diagram through sync.
 */
export const BODY_MIGRATIONS: readonly Migration[] = [
  {
    id: 'body-001',
    name: 'body diagram sync tracking',
    sql: `
ALTER TABLE body_diagram ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;
ALTER TABLE body_diagram ADD COLUMN age_band TEXT NOT NULL DEFAULT 'all';
ALTER TABLE body_diagram ADD COLUMN command_id TEXT;
ALTER TABLE body_diagram ADD COLUMN submitted_at TEXT;
ALTER TABLE body_diagram ADD COLUMN synced_at TEXT;
ALTER TABLE body_diagram ADD COLUMN errors TEXT;
CREATE INDEX body_diagram_contact ON body_diagram (contact_id);
CREATE INDEX body_diagram_previous ON body_diagram (previous_id);
`,
  },
];

interface DiagramRow {
  id: string;
  contact_id: string;
  case_kind: CaseKind;
  case_id: string;
  child_person_id: string;
  state: DiagramState;
  no_visible_injuries: number;
  version: number | null;
  previous_id: string | null;
  rendered_attachment_id: string | null;
  captured_at: string;
  updated_at: string;
  revision: number;
  age_band: string;
  command_id: string | null;
  submitted_at: string | null;
  synced_at: string | null;
  errors: string | null;
}

type DiagramHead = Omit<BodyDiagram, 'markers'>;

const toHead = (r: DiagramRow): DiagramHead => ({
  id: r.id,
  contactId: r.contact_id,
  caseKind: r.case_kind,
  caseId: r.case_id,
  childPersonId: r.child_person_id,
  state: r.state,
  noVisibleInjuries: r.no_visible_injuries === 1,
  version: r.version,
  previousId: r.previous_id,
  revision: r.revision,
  ageBand: r.age_band,
  renderedAttachmentId: r.rendered_attachment_id,
  commandId: r.command_id,
  capturedAt: r.captured_at,
  updatedAt: r.updated_at,
  submittedAt: r.submitted_at,
  syncedAt: r.synced_at,
  errors: r.errors ? (JSON.parse(r.errors) as ErrorDetail[]) : null,
});

export async function insertDiagram(db: Sql, d: Omit<BodyDiagram, 'markers'>): Promise<void> {
  await db.run(
    `INSERT INTO body_diagram (id, contact_id, case_kind, case_id, child_person_id, state, no_visible_injuries, version, previous_id,
       rendered_attachment_id, captured_at, updated_at, revision, age_band, command_id, submitted_at, synced_at, errors)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      d.id, d.contactId, d.caseKind, d.caseId, d.childPersonId, d.state, d.noVisibleInjuries ? 1 : 0, d.version, d.previousId,
      d.renderedAttachmentId, d.capturedAt, d.updatedAt, d.revision, d.ageBand, d.commandId, d.submittedAt, d.syncedAt,
      d.errors ? JSON.stringify(d.errors) : null,
    ],
  );
}

export async function getDiagram(db: Sql, id: string): Promise<BodyDiagram | null> {
  const r = await db.get<DiagramRow>('SELECT * FROM body_diagram WHERE id = ?', [id]);
  if (!r) return null;
  return { ...toHead(r), markers: await listMarkers(db, id) };
}

/** Every diagram of a note, all revisions, oldest first. */
export async function listForContact(db: Sql, contactId: string): Promise<BodyDiagram[]> {
  const rows = await db.all<DiagramRow>('SELECT * FROM body_diagram WHERE contact_id = ? ORDER BY captured_at, revision', [contactId]);
  return Promise.all(rows.map(async (r) => ({ ...toHead(r), markers: await listMarkers(db, r.id) })));
}

/** The newest revision of each diagram of a note: the ones no later revision points to. */
export async function latestForContact(db: Sql, contactId: string): Promise<BodyDiagram[]> {
  const all = await listForContact(db, contactId);
  const replaced = new Set(all.map((d) => d.previousId).filter((x): x is string => !!x));
  return all.filter((d) => !replaced.has(d.id));
}

/** Earlier revisions of a diagram, newest first (MOB-BODY-08 "keep the earlier one"). */
export async function history(db: Sql, id: string): Promise<BodyDiagram[]> {
  const out: BodyDiagram[] = [];
  let d = await getDiagram(db, id);
  while (d?.previousId) {
    d = await getDiagram(db, d.previousId);
    if (d) out.push(d);
  }
  return out;
}

export async function nextRevisionOf(db: Sql, id: string): Promise<string | null> {
  const r = await db.get<{ id: string }>('SELECT id FROM body_diagram WHERE previous_id = ?', [id]);
  return r?.id ?? null;
}

export async function updateDiagram(
  db: Sql,
  id: string,
  patch: Partial<Pick<DiagramHead, 'state' | 'noVisibleInjuries' | 'version' | 'renderedAttachmentId' | 'commandId' | 'submittedAt' | 'syncedAt' | 'errors'>>,
  now: string,
): Promise<void> {
  const map: Record<string, string> = {
    state: 'state',
    noVisibleInjuries: 'no_visible_injuries',
    version: 'version',
    renderedAttachmentId: 'rendered_attachment_id',
    commandId: 'command_id',
    submittedAt: 'submitted_at',
    syncedAt: 'synced_at',
    errors: 'errors',
  };
  const cols: string[] = [];
  const vals: (string | number | null)[] = [];
  for (const [k, v] of Object.entries(patch)) {
    const col = map[k];
    if (!col || v === undefined) continue;
    cols.push(`${col} = ?`);
    if (typeof v === 'boolean') vals.push(v ? 1 : 0);
    else if (k === 'errors') vals.push(v ? JSON.stringify(v) : null);
    else vals.push(v as string | number | null);
  }
  await db.run(`UPDATE body_diagram SET ${[...cols, 'updated_at = ?'].join(', ')} WHERE id = ?`, [...vals, now, id]);
}

export async function deleteDiagram(db: Sql, id: string): Promise<void> {
  await db.run('DELETE FROM body_marker WHERE diagram_id = ?', [id]);
  await db.run('DELETE FROM body_diagram WHERE id = ?', [id]);
}

// ----- markers ------------------------------------------------------------------------------------

export async function listMarkers(db: Sql, diagramId: string): Promise<BodyMarker[]> {
  const rows = await db.all<{ id: string; payload: string }>('SELECT id, payload FROM body_marker WHERE diagram_id = ? ORDER BY ordinal', [diagramId]);
  return rows.map((r) => ({ ...(JSON.parse(r.payload) as Omit<BodyMarker, 'id'>), id: r.id }));
}

export async function getMarker(db: Sql, id: string): Promise<(BodyMarker & { diagramId: string }) | null> {
  const r = await db.get<{ id: string; diagram_id: string; payload: string }>('SELECT id, diagram_id, payload FROM body_marker WHERE id = ?', [id]);
  return r ? { ...(JSON.parse(r.payload) as Omit<BodyMarker, 'id'>), id: r.id, diagramId: r.diagram_id } : null;
}

/** Inserts a marker after the others, or replaces one in place. Numbering follows the order of entry. */
export async function saveMarker(db: Sql, diagramId: string, m: BodyMarker, now: string): Promise<void> {
  const { id, ...payload } = m;
  const existing = await db.get<{ ordinal: number }>('SELECT ordinal FROM body_marker WHERE id = ?', [id]);
  if (existing) {
    await db.run('UPDATE body_marker SET payload = ?, updated_at = ? WHERE id = ?', [JSON.stringify(payload), now, id]);
    return;
  }
  const next = await db.get<{ n: number | null }>('SELECT MAX(ordinal) AS n FROM body_marker WHERE diagram_id = ?', [diagramId]);
  await db.run('INSERT INTO body_marker (id, diagram_id, ordinal, payload, updated_at) VALUES (?, ?, ?, ?, ?)', [
    id,
    diagramId,
    (next?.n ?? 0) + 1,
    JSON.stringify(payload),
    now,
  ]);
}

export async function deleteMarker(db: Sql, id: string): Promise<void> {
  await db.run('DELETE FROM body_marker WHERE id = ?', [id]);
}

/**
 * Synced diagrams are kept read-only while their note is on the device, then removed with it (tech
 * §5.4). Work not yet in CCWIS is never removed.
 */
export async function pruneOrphans(db: Sql): Promise<number> {
  const gone = await db.all<{ id: string }>(
    `SELECT id FROM body_diagram WHERE state IN ('synced', 'superseded') AND contact_id NOT IN (SELECT id FROM contact)`,
  );
  for (const g of gone) await deleteDiagram(db, g.id);
  return gone.length;
}
