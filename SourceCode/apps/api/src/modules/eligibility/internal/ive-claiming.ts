import type { Criterion } from './ive-components.js';
import { monthEnd } from './ive-periods.js';

/**
 * Increment 188 (IVE-FC-33; S3-MX r12–r14 "Court (CTW / RE not in removal month) → Period + Final
 * ER"): month-level claiming of the initial foster care determination. Pure.
 *
 * The court findings the determination relies on (contrary to the welfare in the first ruling,
 * reasonable efforts to prevent removal within the configured days) may be made in a month after the
 * removal. The child is then eligible from removal, but Title IV-E is claimed from the month the last
 * of those findings is made: each month of the first review period is marked `before-findings` or
 * `findings-met`, and `ive.monthly-claiming` says whether such a month is claimable.
 */
export type MonthState = 'before-findings' | 'findings-met';

export interface ClaimMonth {
  /** `YYYY-MM`. */
  readonly month: string;
  readonly claimable: boolean;
  /** The month's outcome: the determination's, or eligible but not reimbursable when not claimable. */
  readonly outcome: string;
  readonly reason: string;
}

const COURT = ['court-ctw', 'court-re'];

/** The date of the last court finding the passed court criteria rely on, or null when none is dated. */
export function findingsOn(criteria: readonly Criterion[]): string | null {
  const dates = criteria
    .filter((c) => COURT.includes(c.key) && c.result === 'pass' && c.on)
    .map((c) => c.on!)
    .sort();
  return dates[dates.length - 1] ?? null;
}

/**
 * The months of the first review period (removal month to the month before the removal anniversary
 * month, or to the exit), each with its state against the findings date.
 */
export function monthStates(
  removedOn: string,
  exitOn: string | null,
  findings: string | null,
): { month: string; state: MonthState }[] {
  const periodEnd = monthEnd(removedOn, 11);
  const last = (exitOn && exitOn < periodEnd ? exitOn : periodEnd).slice(0, 7);
  const from = findings ? findings.slice(0, 7) : null;
  const out: { month: string; state: MonthState }[] = [];
  let [y, m] = removedOn.split('-').map(Number) as [number, number];
  for (let i = 0; i < 24; i++) {
    const month = `${y}-${String(m).padStart(2, '0')}`;
    if (month > last) break;
    out.push({ month, state: from && month < from ? 'before-findings' : 'findings-met' });
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

/** A month's outcome: a month that is not claimable is eligible but not reimbursable. */
export function monthOutcome(outcome: string, claimable: boolean): string {
  return claimable || outcome !== 'eligible-reimbursable' ? outcome : 'eligible-non-reimbursable';
}

/** Whether Title IV-E pays for the month (`YYYY-MM…`): months outside the list follow the outcome. */
export function claimableIn(months: readonly ClaimMonth[] | null, month: string | undefined): boolean {
  if (!months || !month) return true;
  const hit = months.find((m) => m.month === month.slice(0, 7));
  return hit ? hit.claimable : true;
}
