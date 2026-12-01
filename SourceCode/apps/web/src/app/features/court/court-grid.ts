import type { GridColumn, PriorityAlert, SectionMenuItem } from '@ccwis/design/angular';
import type { HearingAlertView, PetitionView } from './court-types';

/**
 * Increment 241 (spec part B §B2): what the Court grids show, framework-free so unit tests check it.
 */

/** The Court sub-sections, each the id of its heading (a section menu of links). */
export const COURT_SECTIONS: readonly SectionMenuItem[] = [
  { id: 'court-petition', label: 'Petition Details', icon: 'file_present' },
  { id: 'court-hearing', label: 'Hearing Details', icon: 'event' },
  { id: 'court-order', label: 'Court Order', icon: 'assessment' },
  { id: 'court-custody', label: 'Legal Custody', icon: 'security' },
  { id: 'court-tpr', label: 'TPR', icon: 'link_off' },
];

/** The petition's Court Petition ID, or the words the reference shows until it is entered. */
export const courtPetitionId = (p: Pick<PetitionView, 'docketNumber'>) =>
  p.docketNumber?.trim() || 'To be confirmed';

/** The clients named on a petition: its child, then the other clients. */
export const petitionClients = (
  p: Pick<PetitionView, 'childPersonId' | 'childName' | 'otherClients'>,
): { id: string; name: string }[] => [{ id: p.childPersonId, name: p.childName }, ...(p.otherClients ?? [])];

/** Hearing Status as the Update Hearing form names it (Q-A9). */
export const HEARING_STATUS: Readonly<Record<string, string>> = {
  scheduled: 'Scheduled',
  held: 'Concluded',
  continued: 'Continued',
  cancelled: 'Cancelled',
};

type PillTone = 'info' | 'success' | 'warning' | 'error' | 'neutral';

/** Increment 258 (look kit): the pill tone of a hearing status (words beside the colour). */
const HEARING_TONE: Readonly<Record<string, PillTone>> = {
  scheduled: 'info',
  held: 'success',
  continued: 'warning',
  cancelled: 'neutral',
};
export const hearingTone = (status: string): PillTone => HEARING_TONE[status] ?? 'neutral';

/**
 * Increment 258 (look kit): the agency's hearing banners (`court.hearing-alerts`, Q-A11) as
 * priority alerts. The banner's words are the detail; the count names how many hearings it is about.
 */
export function hearingAlerts(alerts: readonly HearingAlertView[]): PriorityAlert[] {
  return alerts.map((a, i) => {
    const n = a.hearingIds?.length ?? 0;
    return {
      key: `hearing-alert-${i}`,
      title: n > 1 ? `Upcoming hearings (${n})` : 'Upcoming hearing',
      detail: a.message,
    };
  });
}

/** A `date` and a `time` input in the browser's time zone, as an instant. */
export const dateAndTime = (on: string, time: string) => new Date(`${on}T${time}`).toISOString();

/** An action column (one button per row): never sorted or filtered. */
export function actionColumn<T>(
  key: string,
  label: string,
  action: NonNullable<GridColumn<T>['action']>,
): GridColumn<T> {
  return { key, label, value: () => '', sortable: false, filterable: false, action };
}

/** The Petition Details grid (§B2): CLIENT NAME / TYPE OF PETITION / attorneys / COURT PETITION ID / ACTION. */
export function petitionColumns(
  label: (table: string, key: string) => string,
  record: boolean,
  edit: (p: PetitionView) => void,
): GridColumn<PetitionView>[] {
  return [
    { key: 'client', label: 'Client name', nowrap: false, value: (p) => p.childName },
    {
      key: 'type',
      label: 'Type of petition',
      value: (p) =>
        label('petition-type', p.type) + (p.locked ? ' (parental rights terminated; hearings locked)' : ''),
    },
    // Unified pass (U-GRID): narrower attorney columns so Agency attorney stays in view in the court card.
    {
      key: 'childAttorney',
      label: "Child's attorney",
      minWidth: '7.5rem',
      value: (p) => p.details?.childAttorney ?? '',
    },
    {
      key: 'agencyAttorney',
      label: 'Agency attorney',
      minWidth: '7.5rem',
      value: (p) => p.details?.ldssAttorney ?? '',
    },
    {
      key: 'courtPetitionId',
      label: 'Court petition ID',
      value: (p) => courtPetitionId(p),
      // Increment 258: a petition not yet filed with the court shows as a warning pill.
      pill: (p) => (p.docketNumber?.trim() ? null : 'warning'),
    },
    ...(record
      ? [
          actionColumn<PetitionView>('action', 'Action', {
            label: () => 'Edit',
            ariaLabel: (p) =>
              `Edit the ${label('petition-type', p.type).toLowerCase()} petition of ${p.childName}`,
            disabled: (p) => p.status !== 'open',
            run: edit,
          }),
        ]
      : []),
  ];
}
