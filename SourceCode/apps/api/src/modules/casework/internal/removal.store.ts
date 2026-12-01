import { ConcurrencyConflictError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { livingArrangement, placement, removalEpisode } from '@ccwis/db';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';

/** Persistence helpers for removal episodes and placements (no business rules here). */
export type RemovalRow = typeof removalEpisode.$inferSelect;
export type PlacementRow = typeof placement.$inferSelect;

/** Episode states in which the child is, or is about to be, in out-of-home care. */
export const ACTIVE_EPISODE = ['submitted', 'in-care', 'exit-requested'] as const;

export async function loadRemoval(tx: Tx, id: string): Promise<RemovalRow> {
  const [row] = await tx.db.select().from(removalEpisode).where(eq(removalEpisode.id, id));
  if (!row) throw new NotFoundError('Removal not found');
  return row;
}

export async function saveRemoval(
  tx: Tx,
  current: RemovalRow,
  changes: Partial<RemovalRow>,
): Promise<RemovalRow> {
  const [row] = await tx.db
    .update(removalEpisode)
    .set({ ...changes, version: current.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
    .where(and(eq(removalEpisode.id, current.id), eq(removalEpisode.version, current.version)))
    .returning();
  if (!row) throw new ConcurrencyConflictError('Someone else changed this removal. Reload it and try again.');
  return row;
}

export async function loadPlacement(tx: Tx, id: string): Promise<PlacementRow> {
  const [row] = await tx.db.select().from(placement).where(eq(placement.id, id));
  if (!row) throw new NotFoundError('Placement not found');
  return row;
}

export async function savePlacement(
  tx: Tx,
  current: PlacementRow,
  changes: Partial<PlacementRow>,
): Promise<PlacementRow> {
  const [row] = await tx.db
    .update(placement)
    .set({ ...changes, version: current.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
    .where(and(eq(placement.id, current.id), eq(placement.version, current.version)))
    .returning();
  if (!row)
    throw new ConcurrencyConflictError('Someone else changed this placement. Reload it and try again.');
  return row;
}

export function removals(tx: Tx, caseId: string) {
  return tx.db
    .select()
    .from(removalEpisode)
    .where(eq(removalEpisode.caseId, caseId))
    .orderBy(asc(removalEpisode.removedAt));
}

export function placements(tx: Tx, episodeIds: readonly string[]) {
  if (episodeIds.length === 0) return Promise.resolve([] as PlacementRow[]);
  return tx.db
    .select()
    .from(placement)
    .where(inArray(placement.episodeId, [...episodeIds]))
    .orderBy(asc(placement.startAt));
}

export async function activeRemovals(tx: Tx, caseId: string): Promise<RemovalRow[]> {
  return tx.db
    .select()
    .from(removalEpisode)
    .where(and(eq(removalEpisode.caseId, caseId), inArray(removalEpisode.status, [...ACTIVE_EPISODE])));
}

export function parseInstant(value: string, field: string): Date {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw fieldError(field, 'INVALID_DATE', 'Enter a valid date and time.');
  return d;
}

export function startOfDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

export function fieldError(field: string, code: string, message: string): ValidationError {
  return new ValidationError(message, [{ field, code, message }]);
}

export type LivingArrangementRow = typeof livingArrangement.$inferSelect;

export function arrangements(tx: Tx, episodeIds: readonly string[]) {
  if (episodeIds.length === 0) return Promise.resolve([] as LivingArrangementRow[]);
  return tx.db
    .select()
    .from(livingArrangement)
    .where(inArray(livingArrangement.episodeId, [...episodeIds]))
    .orderBy(asc(livingArrangement.startAt));
}
