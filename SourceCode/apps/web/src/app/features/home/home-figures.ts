import type { CaseRow, ServiceCaseRow, WorkerLoad } from '../../core/api/ccwis-api';

/**
 * Increment 197 (UX rollout, docs/design/ux-redesign-2026-11.md "Role dashboards"): the figures of
 * the workspace's right rail, from data the workspace already loads.
 */

/** A CPS case is listed under Closed once the response is completed (as the worker dashboard). */
const CPS_CLOSED = new Set(['completed', 'appeal', 'appeal-decided', 'expunged', 'cancelled']);
const SERVICE_CLOSED = new Set(['closed', 'cancelled']);

export interface CaseloadFigures {
  /** Open CPS cases on the investigation response (IR and others that are not AR). */
  readonly ir: number;
  /** Open CPS cases on the alternative response. */
  readonly ar: number;
  /** Open service cases. */
  readonly service: number;
  /** Open cases whose next step is past due. */
  readonly nextStepOverdue: number;
  /** CPS cases assigned to the worker and not yet accepted. */
  readonly notAccepted: number;
}

const overdue = (dueAt: string | undefined | null, now: number) => Boolean(dueAt && Date.parse(dueAt) < now);

export function caseloadFigures(
  cases: readonly CaseRow[],
  serviceCases: readonly ServiceCaseRow[],
  now: number,
): CaseloadFigures {
  const cps = cases.filter((c) => !CPS_CLOSED.has(c.status));
  const svc = serviceCases.filter((c) => !SERVICE_CLOSED.has(c.status));
  return {
    ir: cps.filter((c) => c.pathway !== 'ar').length,
    ar: cps.filter((c) => c.pathway === 'ar').length,
    service: svc.length,
    nextStepOverdue:
      cps.filter((c) => overdue(c.nextDue?.dueAt, now)).length +
      svc.filter((c) => overdue(c.nextDue?.dueAt, now)).length,
    notAccepted: cps.filter((c) => c.status === 'assigned').length,
  };
}

export interface TeamFigures {
  readonly people: number;
  readonly overStandard: number;
  readonly overdue: number;
  readonly dueSoon: number;
  readonly openItems: number;
  /** The busiest members first (by share of the standard, then by score), at most `top`. */
  readonly busiest: readonly {
    readonly userId: string;
    readonly name: string;
    readonly load: string;
    readonly overdue: number;
  }[];
}

/** "113% of standard", or the open items when the agency set no standard. */
export const loadText = (w: WorkerLoad): string =>
  w.percentOfStandard === null
    ? `${w.openItems} open ${w.openItems === 1 ? 'item' : 'items'}`
    : `${w.percentOfStandard}% of standard`;

export function teamFigures(workers: readonly WorkerLoad[], top = 4): TeamFigures {
  const sum = (f: (w: WorkerLoad) => number) => workers.reduce((n, w) => n + f(w), 0);
  const busiest = [...workers]
    .sort(
      (a, b) =>
        (b.percentOfStandard ?? -1) - (a.percentOfStandard ?? -1) ||
        b.score - a.score ||
        a.displayName.localeCompare(b.displayName),
    )
    .slice(0, top)
    .map((w) => ({ userId: w.userId, name: w.displayName, load: loadText(w), overdue: w.overdue }));
  return {
    people: workers.length,
    overStandard: workers.filter((w) => w.status === 'over').length,
    overdue: sum((w) => w.overdue),
    dueSoon: sum((w) => w.dueSoon),
    openItems: sum((w) => w.openItems),
    busiest,
  };
}
