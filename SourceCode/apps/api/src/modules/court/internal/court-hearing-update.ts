import { fieldError } from './court.access.js';
import type { HearingDetails } from './court-cjams.js';

/**
 * Increment 241 (OOH-13; spec part B §B2 Update hearing): the checks of the Update Hearing form that
 * hold whatever the status.
 *
 * - Hearing Type is required: when the form sends the hearing types, at least one.
 * - "Is there another court hearing Scheduled?" Yes requires the Next Hearing Date and Type.
 * - "No further involvement with court" is per client: each a client named on the petition. Any
 *   ticked client also sets the hearing's `noFurtherInvolvement` flag (read by earlier screens).
 */
export function hearingUpdateDetails(
  input: {
    readonly anotherHearing?: 'yes' | 'no' | undefined;
    readonly nextHearing?: { scheduledAt: string; type: string } | undefined;
    readonly details?: HearingDetails | undefined;
  },
  petition: { readonly childPersonId: string; readonly otherClientPersonIds: readonly string[] },
): HearingDetails {
  const d = input.details ?? {};
  if (d.hearingTypes && d.hearingTypes.length === 0)
    throw fieldError('details.hearingTypes', 'REQUIRED', 'Choose the hearing type.');
  if (input.anotherHearing === 'yes' && !input.nextHearing)
    throw fieldError(
      'nextHearing',
      'REQUIRED',
      'Give the next hearing date and type, or answer No to another court hearing.',
    );
  if (input.anotherHearing === 'no' && input.nextHearing)
    throw fieldError('nextHearing', 'NOT_SCHEDULED', 'Answer Yes to another court hearing to schedule it.');
  const people = d.noFurtherInvolvementPersonIds;
  if (!people) return d;
  const clients = [petition.childPersonId, ...petition.otherClientPersonIds];
  if (people.some((p) => !clients.includes(p)))
    throw fieldError(
      'details.noFurtherInvolvementPersonIds',
      'NOT_ON_PETITION',
      'Choose clients named on the petition.',
    );
  const unique = [...new Set(people)];
  return { ...d, noFurtherInvolvementPersonIds: unique, noFurtherInvolvement: unique.length > 0 };
}
