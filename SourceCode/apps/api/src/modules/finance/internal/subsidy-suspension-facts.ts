import { addDays, daysInclusive } from './months.js';
import { type SubsidyViolation, validateSuspension } from './subsidy-rates.js';

/**
 * Increment 278 (GAP4-4, GAP4-7…4-12, GAP4-25, GAP4-33…4-36, GAP4-42, GAP4-43; Q11): what the
 * suspension screens and guards read, pure. Dates are `YYYY-MM-DD`. Only the approved dates
 * (`approvedFromOn`, `approvedToOn`) stop payments or lift the placement overlap block; the requested
 * dates (`fromOn`, `toOn`) are what the worker sent and the supervisor decides.
 */

/** A suspension as these facts read it. */
export interface SuspensionFact {
  readonly id: string;
  /** incomplete | review | approved | denied */
  readonly status: string;
  /** system | worker */
  readonly source: string;
  readonly fromOn: string;
  readonly toOn: string | null;
  readonly approvedFromOn: string | null;
  readonly approvedToOn: string | null;
  readonly submittedAt?: Date | null;
}

/** A change of an approved suspension waiting for the supervisor (the approved dates stay in force). */
export const isSuspensionChange = (s: Pick<SuspensionFact, 'status' | 'approvedFromOn'>): boolean =>
  s.status === 'review' && s.approvedFromOn !== null;

/**
 * Guard `not-ended` (GAP4-9, GAP4-36): the worker may change a suspension that is not with the
 * supervisor and, once approved, only while it has no approved end. An ended, approved suspension
 * has no Edit.
 */
export function suspensionEditable(s: Pick<SuspensionFact, 'status' | 'approvedToOn'>): boolean {
  if (s.status === 'incomplete' || s.status === 'denied') return true;
  return s.status === 'approved' && s.approvedToOn === null;
}

/**
 * The guardianship planning "Suspension" step's status (`casework.gap-step-order`): waiting while a
 * suspension is with the supervisor, approved once one is approved, not started without any.
 */
export function suspensionStepStatus(
  rows: readonly Pick<SuspensionFact, 'status'>[],
): 'not-started' | 'in-progress' | 'review' | 'returned' | 'approved' {
  if (rows.some((s) => s.status === 'review')) return 'review';
  if (rows.some((s) => s.status === 'approved')) return 'approved';
  if (rows.some((s) => s.status === 'incomplete')) return 'in-progress';
  if (rows.some((s) => s.status === 'denied')) return 'returned';
  return 'not-started';
}

/** Whether two date ranges share a day (an open end runs on). */
function overlaps(aFrom: string, aTo: string | null, bFrom: string, bTo: string | null): boolean {
  return (bTo === null || aFrom <= bTo) && (aTo === null || bFrom <= aTo);
}

/**
 * Guard `dates-valid` (GAP4-8, GAP4-33, GAP4-43): the end is on or after the start; on or after the
 * placement exit when the child has left care, and not entered while the child is still placed
 * out of home (payments may never overlap foster care); the start is inside the agreement; and the
 * dates do not overlap another suspension of the agreement that is not denied.
 */
export function suspensionViolations(input: {
  readonly id: string | null;
  readonly fromOn: string;
  readonly toOn: string | null;
  readonly agreementStartOn: string | null;
  readonly agreementEndOn: string | null;
  /** The child's last placement on the case: its start and its exit day (null while open). */
  readonly lastPlacement: { readonly startOn: string; readonly exitOn: string | null } | null;
  readonly others: readonly SuspensionFact[];
}): SubsidyViolation[] {
  const last = input.lastPlacement;
  // Only a placement that ends inside the suspension sets the earliest end (GAP4-33).
  const exitOn = last?.exitOn && last.exitOn >= input.fromOn ? last.exitOn : null;
  const out: SubsidyViolation[] = [
    ...validateSuspension({ fromOn: input.fromOn, toOn: input.toOn, placementExitOn: exitOn }),
  ];
  if (input.toOn && last && last.exitOn === null && last.startOn <= input.toOn)
    out.push({
      code: 'suspension-child-in-care',
      message:
        'The child is still placed out of home. Enter the end date once the placement has ended, on or after the exit date.',
      facts: { placementStartOn: last.startOn },
    });
  const start = input.agreementStartOn;
  const end = input.agreementEndOn;
  if ((start && input.fromOn < start) || (end && input.fromOn > end))
    out.push({
      code: 'suspension-outside-agreement',
      message: 'The start date must be within the agreement dates.',
      facts: { ...(start ? { agreementStartOn: start } : {}), ...(end ? { agreementEndOn: end } : {}) },
    });
  const clash = input.others.find(
    (o) => o.id !== input.id && o.status !== 'denied' && overlaps(input.fromOn, input.toOn, o.fromOn, o.toOn),
  );
  if (clash)
    out.push({
      code: 'suspension-overlap',
      message: 'These dates overlap another suspension of this agreement. Change that suspension instead.',
      facts: { suspensionId: clash.id },
    });
  return out;
}

/** The rail's facts (each null when there is no data): payments paused now or from a day, and the change waiting. */
export function suspensionRail(today: string, rows: readonly SuspensionFact[]) {
  const approved = rows.filter((s) => s.approvedFromOn !== null);
  const covering = approved.find(
    (s) => s.approvedFromOn! <= today && (s.approvedToOn === null || today <= s.approvedToOn),
  );
  const upcoming = approved
    .filter((s) => s.approvedFromOn! > today)
    .sort((a, b) => a.approvedFromOn!.localeCompare(b.approvedFromOn!))[0];
  const pending = rows.find((s) => s.status === 'review');
  return {
    active: covering
      ? {
          id: covering.id,
          fromOn: covering.approvedFromOn!,
          toOn: covering.approvedToOn,
          days: daysInclusive(covering.approvedFromOn!, today),
        }
      : null,
    upcoming: upcoming ? { id: upcoming.id, fromOn: upcoming.approvedFromOn! } : null,
    pending: pending
      ? {
          id: pending.id,
          fromOn: pending.fromOn,
          toOn: pending.toOn,
          change: isSuspensionChange(pending),
          submittedAt: pending.submittedAt ? pending.submittedAt.toISOString() : null,
        }
      : null,
  };
}

/** The day after a date (the payments resume the day after an approved end). */
export const resumesOn = (toOn: string): string => addDays(toOn, 1);
