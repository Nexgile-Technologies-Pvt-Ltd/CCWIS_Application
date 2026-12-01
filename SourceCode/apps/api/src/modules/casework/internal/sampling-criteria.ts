import type { SamplingCriteria } from '../casework.api.js';

export interface SamplingRow {
  readonly caseType: string;
  readonly status: string;
  readonly programArea: string;
  readonly orgUnitId: string | null;
  readonly openedAt: Date;
  readonly closedAt: Date | null;
}

const day = (d: string | undefined, end: boolean) =>
  d ? new Date(`${d}T${end ? '23:59:59' : '00:00:00'}Z`) : null;

const within = (set: readonly string[] | undefined, value: string | null) =>
  !set?.length || (value !== null && set.includes(value));

/**
 * Whether a case is in a QA sampling pool (increments 52, 163): case type, program area and team;
 * open, closed or any; opened between two dates; and, for a period under review, open at some time
 * in the period (a closed case: closed within it).
 */
export function matchesSampling(r: SamplingRow, criteria: SamplingCriteria): boolean {
  const from = day(criteria.openedFrom, false);
  const to = day(criteria.openedTo, true);
  const periodFrom = day(criteria.periodFrom, false);
  const periodTo = day(criteria.periodTo, true);
  if (criteria.caseTypes.length && !criteria.caseTypes.includes(r.caseType)) return false;
  if (!within(criteria.programAreas, r.programArea) || !within(criteria.orgUnitIds, r.orgUnitId))
    return false;
  if (criteria.status === 'open' && r.status !== 'open') return false;
  if (criteria.status === 'closed' && r.status !== 'closed') return false;
  if ((from && r.openedAt < from) || (to && r.openedAt > to)) return false;
  if (periodTo && r.openedAt > periodTo) return false;
  if (periodFrom && r.closedAt && r.closedAt < periodFrom) return false;
  if (criteria.status === 'closed' && periodTo && (!r.closedAt || r.closedAt > periodTo)) return false;
  return true;
}
