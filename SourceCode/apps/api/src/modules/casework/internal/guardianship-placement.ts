import { type guardianship, removalEpisode } from '@ccwis/db';
import { and, eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { placements } from './removal.store.js';

type Row = typeof guardianship.$inferSelect;
const DAY = 86_400_000;

/** The child's time with the guardian's home (increment 270). */
export interface GuardianPlacement {
  readonly providerRefId: string;
  /** The first day of the guardian's placements in that removal. */
  readonly startAt: Date;
  /** The end of the last one; null while the child still lives there. */
  readonly endAt: Date | null;
  /** The last placement's structure (placement-structure, '' when not recorded) and AFCARS setting. */
  readonly structure: string;
  readonly setting: string;
  /** The child's removal is still open. */
  readonly inCare: boolean;
}

/** Whole months of `from` → `to` (30.44 days, as the planning rail counts them). */
export const monthsBetween = (from: Date, to: Date): number =>
  Math.max(0, Math.floor((to.getTime() - from.getTime()) / (30.44 * DAY)));

/**
 * Increment 270 (GAP2-8 items 1-2, Q6): the child's placement with the guardian, current or ended.
 * The guardian is the guardianship's home when the worker chose one, else the provider of the
 * child's latest approved placement (the video fills the guardians from the current placement).
 * The finalisation guard of six months with the guardian reads it after the exit from care too
 * (the closing checklist needs the placement ended), so an ended placement still counts.
 */
export async function guardianPlacement(tx: Tx, row: Row): Promise<GuardianPlacement | null> {
  const episodes = await tx.db
    .select({ id: removalEpisode.id, status: removalEpisode.status })
    .from(removalEpisode)
    .where(and(eq(removalEpisode.caseId, row.caseId), eq(removalEpisode.childPersonId, row.childPersonId)));
  const rows = (
    await placements(
      tx,
      episodes.map((e) => e.id),
    )
  ).filter((p) => p.status === 'approved' || p.status === 'ended');
  const provider = row.guardianProviderId ?? rows.at(-1)?.providerRefId;
  const last = rows.filter((p) => p.providerRefId === provider).at(-1);
  if (!last) return null;
  const run = rows.filter((p) => p.episodeId === last.episodeId && p.providerRefId === provider);
  const structure = (last.details as { structure?: unknown }).structure;
  return {
    providerRefId: last.providerRefId,
    startAt: run[0]!.startAt,
    endAt: last.endAt,
    structure: typeof structure === 'string' ? structure : '',
    setting: last.setting,
    inCare: episodes.find((e) => e.id === last.episodeId)?.status !== 'ended',
  };
}
