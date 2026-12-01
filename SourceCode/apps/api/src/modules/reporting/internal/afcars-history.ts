import type { AfcarsEpisode } from '../../casework/casework.api.js';
import type { AfcarsMapper } from './afcars-types.js';

/** What the reporting module read for the period, for the history and sibling elements. */
export interface AfcarsHistorySources {
  readonly episodes: readonly AfcarsEpisode[];
  readonly hearings: readonly { childPersonId: string; type: string; heldOn: string }[];
  readonly reviews: readonly { childPersonId: string; reviewedOn: string }[];
  readonly contacts: readonly {
    childPersonId: string;
    type: string;
    occurredAt: Date;
    inResidence: boolean;
  }[];
  readonly siblings: readonly { personId: string; siblingId: string }[];
}

/** Where the child was placed (the provider) at the instant, or null when not in care. */
export function providerAt(
  episodes: readonly AfcarsEpisode[],
  childPersonId: string,
  at: Date,
): string | null {
  for (const e of episodes) {
    if (e.childPersonId !== childPersonId || e.removedAt > at || (e.exitAt && e.exitAt <= at)) continue;
    const p = e.placements.find((x) => x.startAt <= at && (!x.endAt || x.endAt > at));
    return p?.providerId ?? 'in-care';
  }
  return null;
}

/**
 * The (f)(3)–(f)(6) histories and the (b)(19)–(b)(21) sibling counts of one child. Which hearing
 * types count as reviews or permanency hearings, and which contact types are caseworker visits, are
 * mapping rows (`f.3`, `f.4`, `f.5`). Siblings are counted on the last day of the period.
 */
export function historyFor(
  childPersonId: string,
  src: AfcarsHistorySources,
  map: AfcarsMapper,
  periodEndExclusive: Date,
) {
  const hearings = src.hearings.filter((h) => h.childPersonId === childPersonId);
  const reviews = [
    ...src.reviews.filter((r) => r.childPersonId === childPersonId).map((r) => r.reviewedOn),
    ...hearings.filter((h) => map('f.3', h.type)).map((h) => h.heldOn),
  ].sort();
  const last = new Date(periodEndExclusive.getTime() - 1);
  const own = providerAt(src.episodes, childPersonId, last);
  const siblingIds = [
    ...new Set(src.siblings.filter((s) => s.personId === childPersonId).map((s) => s.siblingId)),
  ];
  const where = siblingIds.map((id) => providerAt(src.episodes, id, last));
  return {
    reviews,
    permanencyHearings: hearings.filter((h) => map('f.4', h.type)).map((h) => h.heldOn),
    visits: src.contacts
      .filter((c) => c.childPersonId === childPersonId && map('f.5', c.type))
      .map((c) => ({ on: c.occurredAt.toISOString().slice(0, 10), inResidence: c.inResidence })),
    siblings: {
      total: siblingIds.length,
      inCare: where.filter((w) => w !== null).length,
      together: own && own !== 'in-care' ? where.filter((w) => w === own).length : 0,
    },
  };
}
