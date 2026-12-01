import { addDays, daysInclusive } from './months.js';

/**
 * Increment 271 (ADR-014): the pure rules of the guardianship and adoption subsidy model. No
 * database, no clock: dates are `YYYY-MM-DD` calendar dates in the agency's time zone and money is
 * integer cents. The values come from `finance.subsidy-parameters` (see `readSubsidyParameters`);
 * the API maps each violation code to a DomainError.
 *
 * Rounding rule (ADR-014): the daily rate is monthly × months-per-year ÷ days-per-year, rounded HALF
 * UP to a whole cent (integer arithmetic, no floating point). A partial month pays daily rate ×
 * payable days, never more than the monthly amount; a whole month pays the monthly amount (Q9).
 *
 * Birthdays: a child born on 29 February reaches an age on 1 March in a common year (the same rule
 * as the other age-based dates of the product).
 */

export type SubsidyProgram = 'guardianship' | 'adoption';
export type SubsidyRecordStatus = 'incomplete' | 'review' | 'approved' | 'denied';
export type SubsidyAgreementStatus = SubsidyRecordStatus | 'ended';

/** `finance.subsidy-parameters`, one field per setting. */
export interface SubsidyParameters {
  readonly endAge: number;
  readonly maxExtendedAge: number;
  readonly rateMaxDays: number;
  readonly rateDefaultYears: number;
  readonly monthsPerYear: number;
  readonly daysPerYear: number;
  /** Q9: true = the daily rate is used only for partial months. */
  readonly partialMonthsOnly: boolean;
  readonly autoSuspendAfterDays: number;
  readonly annualReviewMonths: number;
}

/** The setting key of each parameter in `finance.subsidy-parameters`. */
export const SUBSIDY_PARAMETER_SETTINGS: Readonly<Record<keyof SubsidyParameters, string>> = {
  endAge: 'end-age',
  maxExtendedAge: 'max-extended-age',
  rateMaxDays: 'rate-max-days',
  rateDefaultYears: 'rate-default-years',
  monthsPerYear: 'daily-rate-months-per-year',
  daysPerYear: 'daily-rate-days-per-year',
  partialMonthsOnly: 'daily-rate-partial-months-only',
  autoSuspendAfterDays: 'auto-suspend-after-days',
  annualReviewMonths: 'annual-review-months',
};

/** The product-default values (the table's rows); the API always reads the agency's table. */
export const SUBSIDY_PARAMETER_DEFAULTS: SubsidyParameters = {
  endAge: 18,
  maxExtendedAge: 21,
  rateMaxDays: 365,
  rateDefaultYears: 1,
  monthsPerYear: 12,
  daysPerYear: 365,
  partialMonthsOnly: true,
  autoSuspendAfterDays: 30,
  annualReviewMonths: 12,
};

/** A rule broken by a subsidy record: the code the API maps to a DomainError, and its facts. */
export interface SubsidyViolation {
  readonly code: string;
  readonly message: string;
  readonly facts?: Readonly<Record<string, string | number>>;
}

const violation = (code: string, message: string, facts?: SubsidyViolation['facts']): SubsidyViolation =>
  facts ? { code, message, facts } : { code, message };

function assertCents(cents: number, what: string): void {
  if (!Number.isSafeInteger(cents) || cents < 0)
    throw new RangeError(`${what} must be whole, non-negative cents`);
}

// ---------------------------------------------------------------------------------------------
// Money
// ---------------------------------------------------------------------------------------------

/** a ÷ b rounded half up, for non-negative integers. */
function divideHalfUp(a: number, b: number): number {
  return Math.floor((2 * a + b) / (2 * b));
}

/** Q9: daily rate = monthly × 12 / 365, rounded half up to a whole cent. */
export function dailyRateCents(
  monthlyCents: number,
  p: Pick<SubsidyParameters, 'monthsPerYear' | 'daysPerYear'> = SUBSIDY_PARAMETER_DEFAULTS,
): number {
  assertCents(monthlyCents, 'The monthly amount');
  return divideHalfUp(monthlyCents * p.monthsPerYear, p.daysPerYear);
}

/**
 * The amount for one month of one rate period (Q9). A month with every day payable pays the monthly
 * amount; a partial month pays daily rate × payable days, at most the monthly amount. When the agency
 * turns `partialMonthsOnly` off, every month pays daily rate × payable days.
 */
export function monthAmountCents(
  input: { readonly monthlyCents: number; readonly payableDays: number; readonly daysInMonth: number },
  p: Pick<
    SubsidyParameters,
    'monthsPerYear' | 'daysPerYear' | 'partialMonthsOnly'
  > = SUBSIDY_PARAMETER_DEFAULTS,
): number {
  const { monthlyCents, payableDays, daysInMonth } = input;
  assertCents(monthlyCents, 'The monthly amount');
  if (!Number.isInteger(payableDays) || payableDays < 0 || payableDays > daysInMonth)
    throw new RangeError('The payable days must be between 0 and the days of the month');
  if (payableDays === 0) return 0;
  const byDays = dailyRateCents(monthlyCents, p) * payableDays;
  if (!p.partialMonthsOnly) return byDays;
  return payableDays === daysInMonth ? monthlyCents : Math.min(monthlyCents, byDays);
}

/** A board rate's monthly amount; a rate listed by the day is turned into a month (× 365 ÷ 12). */
export function boardRateMonthlyCents(
  rate: { readonly monthlyRateCents: number | null; readonly dailyRateCents: number },
  p: Pick<SubsidyParameters, 'monthsPerYear' | 'daysPerYear'> = SUBSIDY_PARAMETER_DEFAULTS,
): number {
  if (rate.monthlyRateCents !== null) return rate.monthlyRateCents;
  assertCents(rate.dailyRateCents, 'The daily board rate');
  return divideHalfUp(rate.dailyRateCents * p.daysPerYear, p.monthsPerYear);
}

/** Cents as the dollars a message shows: 123456 → "$1,234.56". */
export function formatDollars(cents: number): string {
  assertCents(cents, 'The amount');
  const dollars = Math.floor(cents / 100).toLocaleString('en-US');
  return `$${dollars}.${String(cents % 100).padStart(2, '0')}`;
}

/** What `finance.subsidy-rate-cap` answers for the program. */
export interface RateCapRule {
  readonly aboveCap: 'refuse' | 'state-office-approval';
  /** The message template; `{cap}` is the cap in dollars. */
  readonly message: string;
}

export interface RateCapResult {
  /** False when no cap is known (no foster care board rate): the caller decides. */
  readonly capKnown: boolean;
  readonly aboveCap: boolean;
  /** The amount is above the cap and allowed (adoption with state-office approval): "Rate override". */
  readonly override: boolean;
  readonly violation: SubsidyViolation | null;
}

/**
 * Q10: an amount above the cap (the monthly board rate of the child's last foster care placement) is
 * refused for guardianship and needs state-office approval and its date for adoption.
 */
export function checkRateCap(
  input: {
    readonly monthlyCents: number;
    readonly capCents: number | null;
    readonly stateOfficeApproved?: boolean | null;
    readonly stateOfficeApprovedOn?: string | null;
  },
  rule: RateCapRule,
): RateCapResult {
  assertCents(input.monthlyCents, 'The monthly amount');
  if (input.capCents === null) return { capKnown: false, aboveCap: false, override: false, violation: null };
  assertCents(input.capCents, 'The cap');
  if (input.monthlyCents <= input.capCents)
    return { capKnown: true, aboveCap: false, override: false, violation: null };
  const message = rule.message.replace('{cap}', formatDollars(input.capCents));
  const facts = { capCents: input.capCents, monthlyCents: input.monthlyCents };
  if (rule.aboveCap === 'refuse')
    return {
      capKnown: true,
      aboveCap: true,
      override: false,
      violation: violation('rate-above-cap', message, facts),
    };
  if (input.stateOfficeApproved === true && input.stateOfficeApprovedOn)
    return { capKnown: true, aboveCap: true, override: true, violation: null };
  return {
    capKnown: true,
    aboveCap: true,
    override: false,
    violation: violation('rate-state-office-approval-required', message, facts),
  };
}

// ---------------------------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------------------------

const DATE = /^\d{4}-\d{2}-\d{2}$/;
function assertDate(date: string, what: string): void {
  if (!DATE.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`)))
    throw new RangeError(`${what} must be a YYYY-MM-DD date`);
}

/** The same day `years` later; 29 February becomes 1 March in a common year. */
export function addYears(date: string, years: number): string {
  assertDate(date, 'The date');
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y + years, m - 1, d)).toISOString().slice(0, 10);
}

/** The agreement's end: the child's birthday at the end age (GAP1-47, ADP3-23: the 18th birthday). */
export function agreementEndOn(
  birthDate: string,
  p: Pick<SubsidyParameters, 'endAge'> = SUBSIDY_PARAMETER_DEFAULTS,
): string {
  return addYears(birthDate, p.endAge);
}

/** The latest end an extension may have: the day before the birthday at the maximum age (21). */
export function latestExtensionEnd(
  birthDate: string,
  p: Pick<SubsidyParameters, 'maxExtendedAge'> = SUBSIDY_PARAMETER_DEFAULTS,
): string {
  return addDays(addYears(birthDate, p.maxExtendedAge), -1);
}

/** The end in force: an approved extension's end, else the agreement's end. */
export function effectiveAgreementEnd(agreement: {
  readonly endOn: string | null;
  readonly extendedTo?: string | null;
}): string | null {
  return agreement.extendedTo ?? agreement.endOn;
}

/** An extension (increment 279) must end after the current end and before the maximum age. */
export function validateExtension(
  input: { readonly extendTo: string; readonly currentEndOn: string; readonly birthDate: string },
  p: Pick<SubsidyParameters, 'maxExtendedAge'> = SUBSIDY_PARAMETER_DEFAULTS,
): SubsidyViolation[] {
  const out: SubsidyViolation[] = [];
  if (input.extendTo <= input.currentEndOn)
    out.push(violation('extension-not-after-end', 'The extension must end after the agreement end date.'));
  const latest = latestExtensionEnd(input.birthDate, p);
  if (input.extendTo > latest)
    out.push(
      violation(
        'extension-after-max-age',
        `The extension must end before the child turns ${p.maxExtendedAge}.`,
        {
          latest,
        },
      ),
    );
  return out;
}

/** Days from begin to end, both counted. */
export function ratePeriodDays(beginOn: string, endOn: string): number {
  assertDate(beginOn, 'The begin date');
  assertDate(endOn, 'The end date');
  return daysInclusive(beginOn, endOn);
}

/**
 * The default end of a rate period (GAP3-11, ADP3-36): the begin date + 1 year − 1 day, but never
 * longer than `rateMaxDays` (a year that holds 29 February would be 366 days: it ends one day earlier).
 */
export function defaultRateEnd(
  beginOn: string,
  p: Pick<SubsidyParameters, 'rateDefaultYears' | 'rateMaxDays'> = SUBSIDY_PARAMETER_DEFAULTS,
): string {
  const yearLater = addDays(addYears(beginOn, p.rateDefaultYears), -1);
  const longest = addDays(beginOn, p.rateMaxDays - 1);
  return yearLater < longest ? yearLater : longest;
}

/** A rate period as the rules read it. */
export interface RatePeriodLike {
  readonly id: string;
  readonly beginOn: string;
  readonly endOn: string;
  /** The end in force once approved (set on every approval); the requested end may be earlier. */
  readonly approvedEndOn?: string | null;
  readonly status: SubsidyRecordStatus;
}

/** The last day a period covers: its requested end, or the approved end in force when later. */
function coveredUntil(p: RatePeriodLike): string {
  return p.approvedEndOn && p.approvedEndOn > p.endOn ? p.approvedEndOn : p.endOn;
}

/** A period that is not denied takes its dates. */
const holdsDates = (p: RatePeriodLike) => p.status !== 'denied';

/** Incomplete, or waiting for the supervisor (a new period or an end-early). */
export const isPendingRate = (p: Pick<RatePeriodLike, 'status'>) =>
  p.status === 'incomplete' || p.status === 'review';

/**
 * The default begin of a new period (increment 275): the day after the latest period that holds
 * dates, else the agreement start (guardianship: the custody and guardianship order date).
 */
export function nextRateBegin(
  agreementStartOn: string | null,
  periods: readonly RatePeriodLike[],
): string | null {
  const ends = periods.filter(holdsDates).map(coveredUntil).sort();
  const last = ends.at(-1);
  return last ? addDays(last, 1) : agreementStartOn;
}

/**
 * Validates a rate period before it is saved or sent: end on or after begin, at most `rateMaxDays`,
 * inside the agreement, no overlap with another period that holds dates, and only one period
 * incomplete or waiting at a time. `candidate.id` names the period being edited (it is not compared
 * with itself).
 */
export function validateRatePeriod(
  candidate: { readonly id?: string | null; readonly beginOn: string; readonly endOn: string },
  context: {
    readonly agreementStartOn: string | null;
    /** The end in force (`effectiveAgreementEnd`). */
    readonly agreementEndOn: string | null;
    readonly periods: readonly RatePeriodLike[];
  },
  p: Pick<SubsidyParameters, 'rateMaxDays'> = SUBSIDY_PARAMETER_DEFAULTS,
): SubsidyViolation[] {
  const { beginOn, endOn } = candidate;
  assertDate(beginOn, 'The begin date');
  assertDate(endOn, 'The end date');
  const out: SubsidyViolation[] = [];
  if (endOn < beginOn) {
    out.push(
      violation('rate-end-before-begin', 'The rate end date must be on or after the rate begin date.'),
    );
  } else if (daysInclusive(beginOn, endOn) > p.rateMaxDays) {
    out.push(
      violation('rate-period-too-long', `A rate period cannot be longer than ${p.rateMaxDays} days.`, {
        days: daysInclusive(beginOn, endOn),
        maxDays: p.rateMaxDays,
      }),
    );
  }
  if (context.agreementStartOn && beginOn < context.agreementStartOn)
    out.push(
      violation('rate-before-agreement-start', 'The rate cannot begin before the agreement start date.', {
        agreementStartOn: context.agreementStartOn,
      }),
    );
  if (context.agreementEndOn && endOn > context.agreementEndOn)
    out.push(
      violation('rate-after-agreement-end', 'The rate cannot end after the agreement end date.', {
        agreementEndOn: context.agreementEndOn,
      }),
    );
  const others = context.periods.filter((o) => o.id !== candidate.id);
  const clash = others.find((o) => holdsDates(o) && o.beginOn <= endOn && beginOn <= coveredUntil(o));
  if (clash)
    out.push(
      violation('rate-period-overlap', 'The rate period overlaps another rate period.', {
        beginOn: clash.beginOn,
        endOn: coveredUntil(clash),
      }),
    );
  if (others.some(isPendingRate))
    out.push(
      violation(
        'rate-period-pending',
        'Another rate period is incomplete or waiting for approval; finish it before adding a new one.',
      ),
    );
  return out;
}

/**
 * Ends an approved period early (increment 275; a switch of payee, increment 279): the period keeps
 * its begin and gets the new end, the approved end stays in force until the supervisor approves, and
 * the next period may begin the day after the new end.
 */
export function endRatePeriodEarly(
  period: RatePeriodLike,
  newEndOn: string,
): { violations: SubsidyViolation[]; endOn: string; approvedEndOn: string; nextBeginOn: string } {
  assertDate(newEndOn, 'The new end date');
  const inForce = period.approvedEndOn ?? period.endOn;
  const out: SubsidyViolation[] = [];
  if (period.status !== 'approved')
    out.push(violation('rate-not-approved', 'Only an approved rate period can be ended early.'));
  if (newEndOn < period.beginOn)
    out.push(
      violation('rate-end-before-begin', 'The rate end date must be on or after the rate begin date.'),
    );
  if (newEndOn >= inForce)
    out.push(
      violation('rate-end-not-earlier', 'The new end date must be before the current end date.', {
        endOn: inForce,
      }),
    );
  return { violations: out, endOn: newEndOn, approvedEndOn: inForce, nextBeginOn: addDays(newEndOn, 1) };
}

// ---------------------------------------------------------------------------------------------
// Suspensions and the placement overlap
// ---------------------------------------------------------------------------------------------

/** GAP4-7, GAP4-42: a re-entry into care suspends payments from the removal date + 30 days. */
export function autoSuspensionStart(
  removalStartOn: string,
  p: Pick<SubsidyParameters, 'autoSuspendAfterDays'> = SUBSIDY_PARAMETER_DEFAULTS,
): string {
  assertDate(removalStartOn, 'The removal date');
  return addDays(removalStartOn, p.autoSuspendAfterDays);
}

/** A suspension's end is on or after its start, and on or after the placement exit (GAP4-33). */
export function validateSuspension(input: {
  readonly fromOn: string;
  readonly toOn?: string | null;
  readonly placementExitOn?: string | null;
}): SubsidyViolation[] {
  assertDate(input.fromOn, 'The start date');
  const out: SubsidyViolation[] = [];
  if (input.toOn && input.toOn < input.fromOn)
    out.push(violation('suspension-end-before-start', 'The end date must be on or after the start date.'));
  if (input.toOn && input.placementExitOn && input.toOn < input.placementExitOn)
    out.push(
      violation('suspension-end-before-exit', 'The end date must be on or after the placement exit date.', {
        placementExitOn: input.placementExitOn,
      }),
    );
  return out;
}

/** A suspension as the rules read it: only the approved dates suspend (Q11). */
export interface SuspensionLike {
  readonly approvedFromOn: string | null;
  readonly approvedToOn: string | null;
}

/** Whether payments are suspended on the day (approved dates only). */
export function suspendedOn(day: string, suspensions: readonly SuspensionLike[]): boolean {
  return suspensions.some(
    (s) =>
      s.approvedFromOn !== null &&
      s.approvedFromOn <= day &&
      (s.approvedToOn === null || day <= s.approvedToOn),
  );
}

/**
 * GAP4-4, GAP4-42 (increment 278): an out-of-home placement may not start on a day an approved
 * agreement pays. It is refused when its start falls inside the agreement and no approved suspension
 * covers that day (Q11: a suspension waiting for the supervisor does not count).
 */
export function placementOverlapsSubsidy(
  placementStartOn: string,
  agreement: {
    readonly status: SubsidyAgreementStatus;
    readonly startOn: string | null;
    readonly endOn: string | null;
    readonly extendedTo?: string | null;
  },
  suspensions: readonly SuspensionLike[],
): boolean {
  assertDate(placementStartOn, 'The placement date');
  if (agreement.status !== 'approved' || !agreement.startOn) return false;
  const end = effectiveAgreementEnd(agreement);
  if (placementStartOn < agreement.startOn || (end !== null && placementStartOn > end)) return false;
  return !suspendedOn(placementStartOn, suspensions);
}
