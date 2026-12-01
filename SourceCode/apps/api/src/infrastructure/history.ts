import { auditEvent } from '@ccwis/db';
import { and, asc, inArray, notLike } from 'drizzle-orm';
import type { Tx } from './unit-of-work.js';

export interface HistoryEntry {
  readonly at: string;
  readonly action: string;
  readonly actorId: string;
  readonly entityType: string;
  readonly entityId: string;
  readonly detail: Readonly<Record<string, unknown>> | null;
}

/**
 * Status and action history come from the audit stream, never from ad-hoc history tables
 * (engineering-standard §6.10). Records write their audit events against the record id, so a
 * timeline is a read of those events.
 */
export async function historyOf(tx: Tx, entityIds: readonly string[]): Promise<HistoryEntry[]> {
  if (entityIds.length === 0) return [];
  const rows = await tx.db
    .select()
    .from(auditEvent)
    // Increment 136: record views are audit only, not the record's history (and would fill the limit).
    .where(and(inArray(auditEvent.entityId, [...entityIds]), notLike(auditEvent.action, '%.viewed')))
    .orderBy(asc(auditEvent.seq))
    .limit(500);
  return rows.map((r) => ({
    at: r.occurredAt.toISOString(),
    action: r.action,
    actorId: r.actorId,
    entityType: r.entityType,
    entityId: r.entityId,
    detail: (r.after as Record<string, unknown> | null) ?? null,
  }));
}
