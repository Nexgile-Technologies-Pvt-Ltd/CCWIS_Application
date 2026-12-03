import type { Sql } from '../driver';

/** Record views, interface actions and sync events made on the device (TA652, MOB-SUM-06). */
export interface LocalAuditEvent {
  event: string;
  entityType: string;
  entityId: string | null;
  at: string;
  detail?: Record<string, string | number | boolean | null>;
}

export async function addAudit(db: Sql, e: LocalAuditEvent): Promise<void> {
  await db.run('INSERT INTO local_audit (event, entity_type, entity_id, at, detail) VALUES (?, ?, ?, ?, ?)', [
    e.event,
    e.entityType,
    e.entityId,
    e.at,
    e.detail ? JSON.stringify(e.detail) : null,
  ]);
}

export async function recentAudit(db: Sql, limit = 100): Promise<(LocalAuditEvent & { id: number })[]> {
  const rows = await db.all<{ id: number; event: string; entity_type: string; entity_id: string | null; at: string; detail: string | null }>(
    'SELECT * FROM local_audit ORDER BY id DESC LIMIT ?',
    [limit],
  );
  return rows.map((r) => ({ id: r.id, event: r.event, entityType: r.entity_type, entityId: r.entity_id, at: r.at, ...(r.detail ? { detail: JSON.parse(r.detail) } : {}) }));
}
