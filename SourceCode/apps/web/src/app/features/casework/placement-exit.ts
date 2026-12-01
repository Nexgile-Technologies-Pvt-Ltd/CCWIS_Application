import type { PlacementExitOptions } from '../../core/api/ccwis-api';

/**
 * Increment 266 (GAP2-31, GAP4-26, GAP4-27; ADP4-11 to ADP4-13): the Exit form's rules on the
 * screen. The API decides the same things (`casework.placement-exit-type`, the date guards); these
 * helpers only keep the form from sending what the API would refuse and word the messages.
 */
export interface ExitForm {
  exitOn: string;
  exitTime: string;
  exitType: string;
  exitReason: string;
  comments: string;
  transferAgency: string;
  justification: string;
  luggage: '' | 'yes' | 'no';
  luggageComments: string;
}

export type ExitField = 'exitOn' | 'exitTime' | 'exitType' | 'exitReason' | 'justification' | 'luggage';

/** The message the reference shows under each required field while it is empty. */
export const EXIT_REQUIRED: Record<ExitField, string> = {
  exitOn: 'Please select the exit date.',
  exitTime: 'Please select the exit time.',
  exitType: 'Please select the exit type.',
  exitReason: 'Please select the reason for exit.',
  justification: 'Please explain why this is the least restrictive placement for the child.',
  luggage: 'Please select if the child had luggage before their removal was exited.',
};

/** The confirmation before a permanent exit is sent (GAP2-31, ADP4-12), in generic words. */
export const PERMANENT_EXIT_CONFIRM =
  'The child’s removal and out-of-home program assignment will end on the exit date once the supervisor approves this exit.';
/** The prompt after a permanent exit is sent (GAP2-31, GAP4-27, ADP4-13). */
export const COURT_PROMPT = 'Please update all legal information in the Court tab.';

type ExitType = PlacementExitOptions['types'][number];

/** The exit type's rule, or null when none is chosen (or the options have not loaded). */
export function exitTypeOf(options: PlacementExitOptions | null, key: string): ExitType | null {
  return options?.types.find((t) => t.key === key) ?? null;
}

/** The Reason for exit keys the chosen type offers, in its order; an empty list offers every key. */
export function exitReasonsFor(
  options: PlacementExitOptions | null,
  type: string,
  all: readonly string[],
): string[] {
  if (!type) return [];
  const offered = exitTypeOf(options, type)?.reasons ?? [];
  return offered.length ? offered.filter((k) => all.includes(k)) : [...all];
}

/**
 * The latest exit date the calendar allows: today (no future exits; GAP4-26, ADP4-11), or the
 * subsidy agreement start when it is earlier (the exit may not pass it: no overlap, ADP4-11).
 */
export function exitMaxOn(options: PlacementExitOptions | null): string | null {
  if (!options) return null;
  const a = options.agreementStartOn;
  return a && a < options.today ? a : options.today;
}

/** The empty required fields, and an out-of-range date, as field → message. */
export function exitProblems(
  f: ExitForm,
  options: PlacementExitOptions | null,
  all: readonly string[],
): Partial<Record<ExitField, string>> {
  const out: Partial<Record<ExitField, string>> = {};
  for (const k of ['exitOn', 'exitTime', 'exitType', 'justification', 'luggage'] as const)
    if (!String(f[k]).trim()) out[k] = EXIT_REQUIRED[k];
  if (f.exitType && (!f.exitReason || !exitReasonsFor(options, f.exitType, all).includes(f.exitReason)))
    out.exitReason = EXIT_REQUIRED.exitReason;
  const max = exitMaxOn(options);
  if (f.exitOn && options && f.exitOn > options.today) out.exitOn = 'The exit date cannot be in the future.';
  else if (f.exitOn && max && f.exitOn > max)
    out.exitOn = `The exit date cannot be after the subsidy agreement start (${max}).`;
  else if (f.exitOn && options && f.exitOn < options.earliestOn)
    out.exitOn = 'The exit date cannot be before the placement began.';
  return out;
}
