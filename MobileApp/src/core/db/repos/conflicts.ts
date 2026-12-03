import type { Sql } from '../driver';

/** Items needing the worker's decision (Spec, tech §7; MOB-SYNC-05). */
export interface FieldConflict {
  field: string;
  label: string;
  base: unknown;
  device: unknown;
  server: unknown;
  /** How the agency's rule settles it (mobile.conflict-rules, C17). */
  action: 'server-wins' | 'worker-chooses' | 'alert-admin';
}

export interface ConflictRecord {
  id: string;
  commandId: string;
  recordType: string;
  recordId: string;
  base: Record<string, unknown> | null;
  local: Record<string, unknown>;
  server: Record<string, unknown>;
  fields: FieldConflict[];
  state: 'open' | 'resolved';
  resolution: Record<string, 'device' | 'server'> | null;
  createdAt: string;
  resolvedAt: string | null;
}

interface Row {
  id: string;
  command_id: string;
  record_type: string;
  record_id: string;
  base: string | null;
  local: string;
  server: string;
  fields: string;
  state: 'open' | 'resolved';
  resolution: string | null;
  created_at: string;
  resolved_at: string | null;
}

const toRecord = (r: Row): ConflictRecord => ({
  id: r.id,
  commandId: r.command_id,
  recordType: r.record_type,
  recordId: r.record_id,
  base: r.base ? JSON.parse(r.base) : null,
  local: JSON.parse(r.local),
  server: JSON.parse(r.server),
  fields: JSON.parse(r.fields),
  state: r.state,
  resolution: r.resolution ? JSON.parse(r.resolution) : null,
  createdAt: r.created_at,
  resolvedAt: r.resolved_at,
});

export async function insertConflict(db: Sql, c: Omit<ConflictRecord, 'state' | 'resolution' | 'resolvedAt'>): Promise<void> {
  await db.run(
    `INSERT INTO conflict (id, command_id, record_type, record_id, base, local, server, fields, state, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`,
    [c.id, c.commandId, c.recordType, c.recordId, c.base ? JSON.stringify(c.base) : null, JSON.stringify(c.local), JSON.stringify(c.server), JSON.stringify(c.fields), c.createdAt],
  );
}

export async function listOpenConflicts(db: Sql): Promise<ConflictRecord[]> {
  const rows = await db.all<Row>(`SELECT * FROM conflict WHERE state = 'open' ORDER BY created_at`);
  return rows.map(toRecord);
}

export async function getConflict(db: Sql, id: string): Promise<ConflictRecord | null> {
  const r = await db.get<Row>('SELECT * FROM conflict WHERE id = ?', [id]);
  return r ? toRecord(r) : null;
}

export async function resolveConflict(db: Sql, id: string, resolution: Record<string, 'device' | 'server'>, now: string): Promise<void> {
  await db.run(`UPDATE conflict SET state = 'resolved', resolution = ?, resolved_at = ? WHERE id = ?`, [JSON.stringify(resolution), now, id]);
}
