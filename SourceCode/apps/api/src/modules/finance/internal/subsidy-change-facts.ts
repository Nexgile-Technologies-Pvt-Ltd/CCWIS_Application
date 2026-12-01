import { addDays } from './months.js';
import {
  endRatePeriodEarly,
  type SubsidyParameters,
  type SubsidyProgram,
  type SubsidyRecordStatus,
  type SubsidyViolation,
  validateExtension,
} from './subsidy-rates.js';

/**
 * Increment 279 (GAP1-43; the client documents' "switch provider" rule): the changes to an agreement
 * in effect, pure. Dates are `YYYY-MM-DD`.
 *
 * - **Switch** (`switch-payee`): the primary guardian or adoptive parent becomes the secondary one and
 *   the other way round, allowed only when both have their own provider ID. On approval the approved
 *   rate period that pays on the effective date ends on that date, and the worker adds a new rate
 *   period for the new primary from the day after.
 * - **Extension**: the agreement's end moves past 18, at most to the day before the 21st birthday
 *   (`max-extended-age`), with a yearly redetermination.
 */

export type SubsidyChangeKind = 'switch-payee' | 'extension';

/** A change as these facts read it. */
export interface ChangeFact {
  readonly id: string;
  readonly kind: string;
  /** incomplete | review | approved | denied */
  readonly status: string;
  readonly effectiveOn: string;
  readonly extendTo: string | null;
  readonly submittedAt?: Date | null;
  readonly decidedAt?: Date | null;
}

/** A rate period as the switch reads it (approved values only pay). */
export interface SwitchRateFact {
  readonly id: string;
  readonly beginOn: string;
  readonly endOn: string;
  readonly approvedEndOn: string | null;
  readonly status: string;
}

const PERSON: Record<SubsidyProgram, { one: string; many: string }> = {
  guardianship: { one: 'guardian', many: 'guardians' },
  adoption: { one: 'adoptive parent', many: 'adoptive parents' },
};

/** The yearly redetermination of an extension past 18 (client documents, generic words). */
export const EXTENSION_REDETERMINATION =
  'An extension past 18 is redetermined every year: the family sends the redetermination documentation each year, and payments continue only while the youth stays eligible, at the latest until the day before the 21st birthday.';

/**
 * Who is switched: the primary becomes the secondary and the other way round. The agreement's
 * providers are used (a guardianship agreement gets them on approval); a guardianship agreement
 * approved without them, or without a secondary, reads the guardians of the guardianship (the
 * application's primary provider and the secondary guardian's own provider).
 */
export function switchProviders(
  agreement: { readonly provider1RefId: string | null; readonly provider2RefId: string | null },
  guardians?: { readonly primary: string | null; readonly secondary: string | null } | null,
): { from: string | null; to: string | null } {
  const from = agreement.provider1RefId ?? guardians?.primary ?? null;
  const secondary = guardians?.secondary && guardians.secondary !== from ? guardians.secondary : null;
  return { from, to: agreement.provider2RefId ?? secondary };
}

/** A change waiting for the supervisor (one at a time per agreement). */
const pendingChange = (changes: readonly ChangeFact[]): ChangeFact | undefined =>
  changes.find((c) => c.status === 'review' || c.status === 'incomplete');

const inForceEnd = (p: SwitchRateFact): string => p.approvedEndOn ?? p.endOn;

/**
 * The approved rate period paying on the effective date that the switch ends on that date, or null
 * when no period pays that day or it already ends that day.
 */
export function rateToEndOnSwitch(
  effectiveOn: string,
  periods: readonly SwitchRateFact[],
): { readonly period: SwitchRateFact; readonly endOn: string; readonly nextBeginOn: string } | null {
  const period = periods.find(
    (p) => p.status === 'approved' && p.beginOn <= effectiveOn && effectiveOn < inForceEnd(p),
  );
  if (!period) return null;
  const ended = endRatePeriodEarly({ ...period, status: period.status as SubsidyRecordStatus }, effectiveOn);
  return ended.violations.length ? null : { period, endOn: ended.endOn, nextBeginOn: ended.nextBeginOn };
}

/**
 * Guard `change-valid` for a switch: both persons have their own provider ID, the date is inside the
 * agreement, no other change or rate period waits for the supervisor, and no approved rate period
 * begins after the effective date (it would keep paying the old primary).
 */
export function switchViolations(input: {
  readonly program: SubsidyProgram;
  readonly fromProviderRefId: string | null;
  readonly toProviderRefId: string | null;
  readonly effectiveOn: string;
  readonly agreementStartOn: string | null;
  readonly agreementEndOn: string | null;
  readonly periods: readonly SwitchRateFact[];
  readonly changes: readonly ChangeFact[];
}): SubsidyViolation[] {
  const words = PERSON[input.program];
  const out: SubsidyViolation[] = [];
  if (!input.fromProviderRefId || !input.toProviderRefId || input.fromProviderRefId === input.toProviderRefId)
    out.push({
      code: 'switch-provider-ids',
      message: `The ${words.one} can be switched only when both the primary and the secondary ${words.one} have their own provider ID.`,
    });
  if (pendingChange(input.changes))
    out.push({
      code: 'change-pending',
      message: 'Another change to this agreement is waiting for the supervisor; wait for the decision first.',
    });
  const { agreementStartOn: start, agreementEndOn: end, effectiveOn } = input;
  if ((start && effectiveOn < start) || (end && effectiveOn > end))
    out.push({
      code: 'change-outside-agreement',
      message: 'The effective date must be within the agreement dates.',
      facts: { ...(start ? { agreementStartOn: start } : {}), ...(end ? { agreementEndOn: end } : {}) },
    });
  if (input.periods.some((p) => p.status === 'incomplete' || p.status === 'review'))
    out.push({
      code: 'rate-period-pending',
      message: 'A rate period is incomplete or waiting for approval; finish it before the switch.',
    });
  const later = input.periods.find((p) => p.status === 'approved' && p.beginOn > effectiveOn);
  if (later)
    out.push({
      code: 'switch-before-rate',
      message:
        'An approved rate period begins after the effective date. Choose an effective date in the current rate period or later.',
      facts: { beginOn: later.beginOn },
    });
  return out;
}

/** Guard `change-valid` for an extension: the agreement's end, the birth date and the age limit. */
export function extensionViolations(
  input: {
    readonly extendTo: string;
    readonly currentEndOn: string | null;
    readonly birthDate: string | null;
    readonly changes: readonly ChangeFact[];
  },
  p: Pick<SubsidyParameters, 'maxExtendedAge'>,
): SubsidyViolation[] {
  const out: SubsidyViolation[] = [];
  if (pendingChange(input.changes))
    out.push({
      code: 'change-pending',
      message: 'Another change to this agreement is waiting for the supervisor; wait for the decision first.',
    });
  if (!input.currentEndOn)
    out.push({ code: 'extension-no-end', message: 'The agreement has no end date to extend.' });
  if (!input.birthDate)
    out.push({
      code: 'extension-no-birth-date',
      message: "Record the child's date of birth before extending the agreement.",
    });
  if (input.currentEndOn && input.birthDate)
    out.push(
      ...validateExtension(
        { extendTo: input.extendTo, currentEndOn: input.currentEndOn, birthDate: input.birthDate },
        p,
      ),
    );
  return out;
}

/** When an extension takes effect: the day after the end in force. */
export const extensionEffectiveOn = (currentEndOn: string): string => addDays(currentEndOn, 1);

/** Why a change cannot be requested now, or null. */
export function changeBlockedReason(agreementStatus: string, changes: readonly ChangeFact[]): string | null {
  if (agreementStatus !== 'approved') return 'Changes can be requested once the agreement is approved.';
  if (pendingChange(changes))
    return 'A change to this agreement is waiting for the supervisor; wait for the decision first.';
  return null;
}

/** The rail's facts (each null when there is no data). */
export function changeRail(
  agreement: { readonly endOn: string | null; readonly extendedTo: string | null },
  changes: readonly ChangeFact[],
) {
  const pending = pendingChange(changes);
  const switches = changes
    .filter((c) => c.kind === 'switch-payee' && c.status === 'approved')
    .sort((a, b) => b.effectiveOn.localeCompare(a.effectiveOn));
  return {
    extendedTo: agreement.extendedTo,
    originalEndOn: agreement.extendedTo ? agreement.endOn : null,
    lastSwitchOn: switches[0]?.effectiveOn ?? null,
    pending: pending
      ? {
          id: pending.id,
          kind: pending.kind,
          effectiveOn: pending.effectiveOn,
          extendTo: pending.extendTo,
          submittedAt: pending.submittedAt ? pending.submittedAt.toISOString() : null,
        }
      : null,
  };
}
