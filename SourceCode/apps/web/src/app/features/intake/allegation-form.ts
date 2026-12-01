/**
 * The Add allegation form (intake Allegations step).
 *
 * CPS-037: once a maltreatment type is chosen, its sub-type (where the type lists any), the incident
 * date, the alleged victim and the alleged maltreater are required before the allegation is added.
 * CPS-038: each allegation records its own incident location and address.
 */
/** The Allegations step's address search (re-exported here to keep the wizard's imports short). */
export { AddressSearchComponent } from '../../shared/address-search.component';

export interface AllegationForm {
  victimParticipantId: string;
  maltreatorParticipantId: string;
  type: string;
  subtype: string;
  incidentDate: string;
  incidentLocation: string;
  incidentAddress: string;
}

export type AllegationField = 'type' | 'subtype' | 'incidentDate' | 'victim' | 'maltreator';

const LABELS: Readonly<Record<AllegationField, string>> = {
  type: 'Maltreatment type',
  subtype: 'Sub-type',
  incidentDate: 'Incident date',
  victim: 'Alleged victim',
  maltreator: 'Alleged maltreator',
};

export function blankAllegation(): AllegationForm {
  return {
    victimParticipantId: '',
    maltreatorParticipantId: '',
    type: '',
    subtype: '',
    incidentDate: '',
    incidentLocation: '',
    incidentAddress: '',
  };
}

/** Which required fields are still empty; `hasSubtypes`: the chosen type lists sub-types. */
export function allegationEmpty(a: AllegationForm, hasSubtypes: boolean): Record<AllegationField, boolean> {
  return {
    type: !a.type,
    subtype: Boolean(a.type && hasSubtypes && !a.subtype),
    incidentDate: !a.incidentDate,
    victim: !a.victimParticipantId,
    maltreator: !a.maltreatorParticipantId,
  };
}

/** The labels of the required fields still empty, in form order. */
export function allegationMissing(a: AllegationForm, hasSubtypes: boolean): string[] {
  const empty = allegationEmpty(a, hasSubtypes);
  return (Object.keys(LABELS) as AllegationField[]).filter((k) => empty[k]).map((k) => LABELS[k]);
}

/** CPS-038: an allegation's date and place on one line ('' when none is recorded). */
export function allegationWhere(a: {
  incidentDate: string | null;
  incidentLocation?: string | null;
  incidentAddress?: string | null;
}): string {
  const place = [a.incidentLocation, a.incidentAddress].filter(Boolean).join(', ');
  return [a.incidentDate, place].filter(Boolean).join(' · ');
}

/**
 * What Add allegation sends. CPS-038: a location or address left empty takes the incident's (the
 * report's) one, so a single-place report needs nothing more.
 */
export function allegationBody(
  a: AllegationForm,
  incident: { incidentLocation: string; incidentAddress: string },
): Record<string, string> {
  const location = a.incidentLocation.trim() || incident.incidentLocation.trim();
  const address = a.incidentAddress.trim() || incident.incidentAddress.trim();
  return {
    victimParticipantId: a.victimParticipantId,
    maltreatorParticipantId: a.maltreatorParticipantId,
    type: a.type,
    ...(a.subtype ? { subtype: a.subtype } : {}),
    ...(a.incidentDate ? { incidentDate: a.incidentDate } : {}),
    ...(location ? { incidentLocation: location } : {}),
    ...(address ? { incidentAddress: address } : {}),
  };
}

/** Moves focus to the first field flagged invalid inside `scope` once the flags have rendered. */
export function focusFirstInvalid(scope: string): void {
  setTimeout(() => document.querySelector<HTMLElement>(`${scope} [aria-invalid="true"]`)?.focus());
}
