import { addDays, daysInclusive } from './months.js';
import {
  dailyRateCents,
  defaultRateEnd,
  isPendingRate,
  nextRateBegin,
  type RatePeriodLike,
  type SubsidyParameters,
} from './subsidy-rates.js';

/**
 * Increment 275 (GAP3-10…3-21, ADP3-35…3-42): what the rate periods' screens show, pure. Dates are
 * `YYYY-MM-DD`, money integer cents; the parameters come from `finance.subsidy-parameters`.
 */

/** A rate period as these facts read it. */
export interface RatePeriodFact extends RatePeriodLike {
  readonly monthlyCents: number;
  /** The decision date of the first approval (D6); set means the period was approved before. */
  readonly approvalOn: string | null;
  readonly submittedAt?: Date | null;
}

/** An approved period sent back to the supervisor with an earlier end (it keeps paying meanwhile). */
export const isEndEarly = (p: { readonly status: string; readonly approvalOn: string | null }): boolean =>
  p.status === 'review' && p.approvalOn !== null;

/** The last day a period pays: the approved end in force (null when never approved). */
const paysUntil = (p: RatePeriodFact): string | null =>
  p.approvalOn !== null || p.status === 'approved' ? (p.approvedEndOn ?? null) : null;

/**
 * The guardianship planning step's status (casework.gap-step-order): approved once a period has
 * been approved (a renewal waiting for the supervisor does not lock the later steps again);
 * otherwise the latest period's state.
 */
export function rateStepStatus(
  periods: readonly RatePeriodFact[],
): 'not-started' | 'in-progress' | 'review' | 'returned' | 'approved' {
  if (periods.some((p) => paysUntil(p) !== null)) return 'approved';
  if (periods.some((p) => p.status === 'review')) return 'review';
  if (periods.some((p) => p.status === 'incomplete')) return 'in-progress';
  if (periods.some((p) => p.status === 'denied')) return 'returned';
  return 'not-started';
}

/**
 * The add dialog's defaults (GAP3-11, ADP3-36): transaction date today; begin = the agreement start
 * or the day after the previous period; end = begin + 1 year − 1 day (at most `rate-max-days`) and
 * not after the agreement end. Null when the agreement has no start or is fully covered.
 */
export function rateDefaults(
  input: {
    readonly today: string;
    readonly agreementStartOn: string | null;
    readonly agreementEndOn: string | null;
    readonly periods: readonly RatePeriodLike[];
  },
  p: Pick<SubsidyParameters, 'rateDefaultYears' | 'rateMaxDays'>,
): { transactionOn: string; beginOn: string; endOn: string } | null {
  const beginOn = nextRateBegin(input.agreementStartOn, input.periods);
  if (!beginOn) return null;
  if (input.agreementEndOn && beginOn > input.agreementEndOn) return null;
  const end = defaultRateEnd(beginOn, p);
  const endOn = input.agreementEndOn && end > input.agreementEndOn ? input.agreementEndOn : end;
  return { transactionOn: input.today, beginOn, endOn };
}

/** Why "+Add" is disabled, or null when a period can be added. */
export function addBlockedReason(
  periods: readonly RatePeriodLike[],
  defaults: ReturnType<typeof rateDefaults>,
): string | null {
  if (periods.some(isPendingRate))
    return 'A rate period is incomplete or waiting for approval; finish it before adding a new one.';
  if (!defaults) return 'The rate periods already cover the agreement to its end date.';
  return null;
}

/** The rail's rate facts (each null when there is no data, so the widget hides it). */
export interface RateRailFacts {
  /** The approved period paying today, with its daily rate (Q9) and days left. */
  readonly current: {
    readonly monthlyCents: number;
    readonly dailyCents: number;
    readonly beginOn: string;
    readonly endOn: string;
    readonly daysLeft: number;
  } | null;
  /** The next renewal: the day after the last approved period, when no later period follows yet. */
  readonly nextPeriodBy: string | null;
  /** The period incomplete or waiting for the supervisor. */
  readonly pending: {
    readonly id: string;
    readonly status: string;
    readonly endEarly: boolean;
    readonly beginOn: string;
    readonly endOn: string;
    readonly monthlyCents: number;
    readonly submittedAt: string | null;
  } | null;
}

export function rateRail(
  input: {
    readonly today: string;
    readonly agreementEndOn: string | null;
    readonly periods: readonly RatePeriodFact[];
  },
  p: Pick<SubsidyParameters, 'monthsPerYear' | 'daysPerYear'>,
): RateRailFacts {
  const { today, periods } = input;
  const paying = periods.find((x) => {
    const until = paysUntil(x);
    return until !== null && x.beginOn <= today && today <= until;
  });
  const current = paying
    ? {
        monthlyCents: paying.monthlyCents,
        dailyCents: dailyRateCents(paying.monthlyCents, p),
        beginOn: paying.beginOn,
        endOn: paysUntil(paying)!,
        daysLeft: daysInclusive(today, paysUntil(paying)!),
      }
    : null;
  const lastPaid = periods
    .map(paysUntil)
    .filter((x): x is string => x !== null)
    .sort()
    .at(-1);
  const pendingRow = periods.find(isPendingRate) ?? null;
  // A pending new period renews it already; an early end does not.
  const renewing = pendingRow !== null && !isEndEarly(pendingRow);
  const next = lastPaid ? addDays(lastPaid, 1) : null;
  const nextPeriodBy =
    next && !renewing && (!input.agreementEndOn || next <= input.agreementEndOn) ? next : null;
  return {
    current,
    nextPeriodBy,
    pending: pendingRow
      ? {
          id: pendingRow.id,
          status: pendingRow.status,
          endEarly: isEndEarly(pendingRow),
          beginOn: pendingRow.beginOn,
          endOn: pendingRow.endOn,
          monthlyCents: pendingRow.monthlyCents,
          submittedAt: pendingRow.submittedAt ? pendingRow.submittedAt.toISOString() : null,
        }
      : null,
  };
}
