import { permanencyPlan, permanencyReview } from '@ccwis/db';
import { eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { RowHistory } from '../../audit/audit.api.js';
import type { UserDirectory } from '../../authz/authz.api.js';

/** Columns that are bookkeeping, not what the worker or the supervisor changed. */
const HIDDEN = new Set([
  'id',
  'agency_id',
  'case_id',
  'plan_id',
  'version',
  'created_at',
  'created_by',
  'updated_at',
  'updated_by',
  'deleted_at',
  'deleted_by',
  'workflow_version',
  'questions_response_id',
  'response_id',
]);
const RECORD: Record<string, string> = {
  'casework.permanency_plan': 'Permanency plan',
  'casework.permanency_review': 'Plan review',
};

/** `goal_set_on` → "Goal set on". */
const label = (column: string) =>
  column.charAt(0).toUpperCase() + column.slice(1).replace(/_/g, ' ').replace(/ id$/, '');
const text = (v: unknown): string =>
  v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);

/**
 * Increment 235 (spec part B, B10 "Audit Log"): the captured changes (audit.row_change, increment
 * 136) of a case's permanency plans and their reviews, newest first: when, who, which record and
 * each changed field from and to. The same shape as the Child Removal audit log (increment 189).
 */
export async function permanencyAuditLog(
  tx: Tx,
  deps: { history: RowHistory; users: UserDirectory },
  caseId: string,
) {
  const plans = await tx.db
    .select({ id: permanencyPlan.id })
    .from(permanencyPlan)
    .where(eq(permanencyPlan.caseId, caseId));
  const reviews = await tx.db
    .select({ id: permanencyReview.id })
    .from(permanencyReview)
    .where(eq(permanencyReview.caseId, caseId));
  const ids: Record<string, string[]> = {
    'casework.permanency_plan': plans.map((p) => p.id),
    'casework.permanency_review': reviews.map((r) => r.id),
  };
  const entries = [];
  for (const [table, rowIds] of Object.entries(ids)) {
    if (!rowIds.length) continue;
    for (const c of await deps.history.changes(tx, table, rowIds)) {
      const columns = Object.keys(c.after ?? c.before ?? {}).filter((k) => !HIDDEN.has(k));
      const changes = columns.flatMap((column) => {
        const from = text(c.before?.[column]);
        const to = text(c.after?.[column]);
        return from === to ? [] : [{ field: label(column), from, to }];
      });
      if (changes.length || c.action !== 'update')
        entries.push({
          at: c.occurredAt,
          actorId: c.actorId,
          record: RECORD[table] ?? table,
          action: c.action,
          changes: c.action === 'insert' ? [] : changes,
        });
    }
  }
  entries.sort((a, b) => b.at.localeCompare(a.at));
  const names = await deps.users.names(tx, [
    ...new Set(entries.flatMap((e) => (e.actorId ? [e.actorId] : []))),
  ]);
  return entries.map(({ actorId, ...e }) => ({
    ...e,
    by: actorId ? (names[actorId] ?? 'Unknown user') : 'System',
  }));
}
