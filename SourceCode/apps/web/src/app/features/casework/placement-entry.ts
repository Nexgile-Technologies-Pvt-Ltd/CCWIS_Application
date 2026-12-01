import type { ApiProblem } from '../../core/api/api';

/**
 * Increment 243 (spec part B, B6 "Add provider form" and "Messages"): the pure rules of the Add
 * Provider form, kept out of the component so they can be unit tested. The messages the video shows
 * are word for word; the other required fields use the same "Please select …" form.
 */
export const MSG_BEGIN_DATE = 'Please select Placement Begin Date.';
export const MSG_LUGGAGE = 'Please select Luggage at the time of Placement';
export const MSG_RETRY = 'Something went wrong! Please retry';
export const MSG_ADDED = 'Placement added successfully';

/** The Add Provider answers the checks read. */
export interface PlacementEntry {
  readonly providerId: string;
  readonly responseAccepted: '' | 'yes' | 'no';
  readonly declineReason: string;
  readonly responseComments: string;
  readonly structure: string;
  readonly startOn: string;
  readonly startTime: string;
  readonly outsideJurisdiction: boolean;
  readonly location: string;
  readonly jurisdiction: string;
  readonly justification: string;
  readonly luggageHad: '' | 'yes' | 'no';
  readonly exception: boolean;
  readonly exceptionReason: string;
}

/** One unmet required field: the control to focus and the message. */
export interface Missing {
  readonly field: string;
  readonly message: string;
}

/**
 * What Send for approval still needs, in the form's order. A declined response ("No") needs only the
 * structure, Reason for Decline and Comments: it is saved as declined, with no placement entry.
 */
export function placementMissing(f: PlacementEntry): Missing[] {
  const out: Missing[] = [];
  const need = (ok: boolean, field: string, message: string) => {
    if (!ok) out.push({ field, message });
  };
  need(!!f.providerId, 'provider', 'Please select a provider from the search results.');
  need(!!f.responseAccepted, 'resp', 'Please select Response Accepted.');
  if (f.responseAccepted === 'no') {
    need(!!f.declineReason, 'decline', 'Please select Reason for Decline.');
    need(!!f.responseComments.trim(), 'rc', 'Please enter Comments.');
  }
  need(!!f.structure, 'structure', 'Please select Placement Structure.');
  if (f.responseAccepted === 'no') return out;
  if (f.outsideJurisdiction) {
    need(!!f.location && f.location !== 'in-state', 'location', 'Please select where the placement is.');
    need(!!f.jurisdiction.trim(), 'jurisdiction', 'Please enter the state, tribal service area or country.');
  }
  need(!!f.startOn, 'startOn', MSG_BEGIN_DATE);
  need(!!f.startTime, 'startTime', 'Please select Placement Begin Time.');
  need(
    f.justification.trim().length >= 10,
    'justification',
    'Please explain why this is the Least Restrictive Placement for the child.',
  );
  need(!!f.luggageHad, 'luggage', MSG_LUGGAGE);
  if (f.exception)
    need(
      f.exceptionReason.trim().length >= 10,
      'exception',
      'Please explain why the supervisor should approve this provider as an exception.',
    );
  return out;
}

/**
 * The lines an API failure shows on the placement screens. The server's B6 messages (the vacancy
 * and kinship refusals, the overlap) are shown as they come, each once, with no full stop added;
 * an unexpected failure (no answer, or a server error) is "Something went wrong! Please retry".
 */
export function placementProblemLines(p: ApiProblem): string[] {
  if (p.status === 0 || p.status >= 500) return [MSG_RETRY];
  const lines = [p.message, ...p.details.map((d) => d.message)].map((m) => m.trim()).filter(Boolean);
  return [...new Set(lines)];
}

/** The placement structure the chosen provider offers first, to pre-fill the form (OOH-29). */
export function structureFromProvider(
  offered: readonly string[] | null | undefined,
  known: readonly string[],
): string {
  return (offered ?? []).find((s) => known.includes(s)) ?? '';
}
