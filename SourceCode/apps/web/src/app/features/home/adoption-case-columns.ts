import type { GridColumn } from '@ccwis/design/angular';
import { shortDate } from '@ccwis/design/time';
import type { ServiceCaseRow } from '../../core/api/casework-types';

/** Increment 284 (ADP4-35): an adoption case (the case type, or its program area). */
export const isAdoptionRow = (c: Pick<ServiceCaseRow, 'caseType' | 'programArea'>): boolean =>
  c.caseType === 'adoption' || c.programArea === 'adoption';

/** An open adoption case reads "In progress" (the video's status); a closed one keeps its label. */
const STATUS: Readonly<Record<string, string>> = {
  open: 'In progress',
  'closure-requested': 'In progress',
  closed: 'Closed',
  cancelled: 'Cancelled',
};
const status = (c: ServiceCaseRow) => STATUS[c.status] ?? c.status;
const day = (v: string | null | undefined) => (v ? shortDate(v) : '—');

/**
 * Increment 284 (ADP4-35, GAP2-2 "My Adoption Case"): the columns of the worker's adoption cases —
 * case number, child (the new identity), start (the finalisation date, the case's service start),
 * planned end (the 18th birthday, or the extension), next annual review and status. Dates have no
 * times (defect D19 not copied).
 */
export function adoptionCaseColumns(
  nextReview: (caseId: string) => string | null,
  open: GridColumn<ServiceCaseRow>,
): GridColumn<ServiceCaseRow>[] {
  return [
    {
      key: 'n',
      label: 'Case number',
      value: (c) => c.caseNumber,
      link: (c) => `/app/casework/cases/${c.id}`,
    },
    { key: 'c', label: 'Child name', value: (c) => c.childName || c.focus || '—' },
    {
      key: 's',
      label: 'Start date',
      value: (c) => day(c.serviceStartOn),
      sortValue: (c) => c.serviceStartOn ?? '',
    },
    {
      key: 'e',
      label: 'Planned end date',
      value: (c) => day(c.plannedEndOn),
      sortValue: (c) => c.plannedEndOn ?? '',
    },
    {
      key: 'r',
      label: 'Next annual review',
      value: (c) => day(nextReview(c.id)),
      sortValue: (c) => nextReview(c.id) ?? '',
    },
    { key: 'st', label: 'Status', value: status, pill: (c) => (c.status === 'closed' || c.status === 'cancelled' ? 'neutral' : 'info') },
    open,
  ];
}
