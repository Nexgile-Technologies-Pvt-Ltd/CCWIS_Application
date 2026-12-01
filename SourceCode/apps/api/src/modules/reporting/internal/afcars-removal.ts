import type { AfcarsEpisode } from '../../casework/casework.api.js';
import type { AfcarsMapper, ElementError } from './afcars-types.js';

type Err = (element: string, kind: ElementError['kind'], message: string) => void;
const day = (d: Date) => d.toISOString().slice(0, 10);

/**
 * (d)(3) environment at removal and (d)(5)–(d)(6) sex trafficking (increment 34). Not recorded is
 * reported blank and as missing, never as "no" (1355.43(d)).
 */
export function removalFacts(e: AfcarsEpisode, map: AfcarsMapper, err: Err) {
  const on = day(e.removedAt);
  const d3 = e.environmentAtRemoval ? (map('d.3', e.environmentAtRemoval)?.value ?? null) : null;
  if (!e.environmentAtRemoval)
    err('d.3', 'missing', `The environment at the removal of ${on} is not recorded.`);
  else if (!d3) err('d.3', 'invalid', `Environment "${e.environmentAtRemoval}" has no federal mapping.`);
  if (!e.traffickingBefore)
    err('d.5', 'missing', `Sex trafficking before the removal of ${on} is not recorded.`);
  if (!e.traffickingInCare)
    err('d.6', 'missing', `Sex trafficking during the episode of ${on} is not recorded.`);
  const before = e.traffickingBefore === 'yes';
  const during = e.traffickingInCare === 'yes';
  return {
    d3,
    d5: {
      victim: e.traffickingBefore,
      reported: before ? (e.traffickingBeforeReportedOn ? 'yes' : 'no') : null,
      date: before ? e.traffickingBeforeReportedOn : null,
    },
    d6: {
      victim: e.traffickingInCare,
      reported: during ? (e.traffickingInCareReportDates.length ? 'yes' : 'no') : null,
      dates: during ? e.traffickingInCareReportDates : [],
    },
  };
}

/**
 * (e)(5)–(e)(6) where a living arrangement is. A runaway is "runaway or whereabouts unknown"; a
 * placement reports its recorded location; other arrangements have none recorded yet.
 */
export function arrangementLocation(
  a: { at: Date; runaway: boolean; location: string | null; jurisdiction: string | null },
  map: AfcarsMapper,
  err: Err,
): { e5: string | null; e6: string | null } {
  if (a.runaway) return { e5: 'Runaway or whereabouts unknown', e6: null };
  const e5 = a.location ? (map('e.5', a.location)?.value ?? null) : null;
  if (!a.location)
    err('e.5', 'missing', `The location of the living arrangement of ${day(a.at)} is not recorded.`);
  else if (!e5) err('e.5', 'invalid', `Location "${a.location}" has no federal mapping.`);
  return { e5, e6: a.location && a.location !== 'in-state' ? a.jurisdiction : null };
}

/** (g)(4) the receiving agency of a transfer. */
export function transferAgency(e: AfcarsEpisode, map: AfcarsMapper, err: Err): string | null {
  if (e.exitReason !== 'transfer') return null;
  const g4 = e.exitTransferAgency ? (map('g.4', e.exitTransferAgency)?.value ?? null) : null;
  if (!e.exitTransferAgency)
    err('g.4', 'missing', 'The agency the child was transferred to is not recorded.');
  else if (!g4) err('g.4', 'invalid', `Transfer agency "${e.exitTransferAgency}" has no federal mapping.`);
  return g4;
}
