import { ConcurrencyConflictError } from '@ccwis/contracts';
import { and, eq } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import {
  assertNotSealedCase,
  type ServiceCaseContext,
  type ServiceCases,
} from '../../casework/casework.api.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import { ICWA_RECORD } from '../icwa.api.js';
import { fieldError } from './icwa.store.js';

/** Increment 179: the case the record is made on, not sealed, with the child as a child of it. */
export async function childCase(
  tx: Tx,
  cases: ServiceCases,
  childId: string,
  caseId: string,
): Promise<ServiceCaseContext> {
  const ctx = await cases.context(tx, caseId);
  assertNotSealedCase(ctx);
  if (!ctx.members.some((m) => m.personId === childId && m.roles.includes('child')))
    throw fieldError('caseId', 'NOT_A_CHILD', 'The child is not a child of this case.');
  return ctx;
}

/** A setting of `icwa.court-timeframes` (increment 179). */
export async function courtSetting(
  tx: Tx,
  defs: DefinitionReader,
  setting: string,
): Promise<string | number | null> {
  const value = (await defs.decide(tx, 'icwa.court-timeframes', { setting })).outputs[0]?.['value'];
  return typeof value === 'number' || typeof value === 'string' ? value : null;
}

export const plusDays = (on: string, days: number) =>
  new Date(Date.parse(`${on}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export function notAfter(field: string, on: string | null | undefined, today: string, label = 'date') {
  if (on && on > today) throw fieldError(field, 'IN_FUTURE', `The ${label} cannot be in the future.`);
}

export const blank = (v: string | null | undefined) => v?.trim() || null;

export function audit(tx: Tx, childId: string, action: string, after: Record<string, unknown>) {
  return tx.audit({ action, entityType: ICWA_RECORD, entityId: childId, after });
}

interface Versioned {
  id: string;
  version: number;
}

/** Compare-and-swap update of one row (every save bumps the version). */
export async function saveRow<R extends Versioned>(
  tx: Tx,
  table: PgTable & { id: PgColumn; version: PgColumn },
  row: R,
  changes: Partial<R>,
  what: string,
): Promise<R> {
  const [saved] = (await tx.db
    .update(table)
    .set({ ...changes, version: row.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now } as never)
    .where(and(eq(table.id, row.id), eq(table.version, row.version)))
    .returning()) as R[];
  if (!saved) throw new ConcurrencyConflictError(`Someone else changed this ${what}. Reload it.`);
  return saved;
}
