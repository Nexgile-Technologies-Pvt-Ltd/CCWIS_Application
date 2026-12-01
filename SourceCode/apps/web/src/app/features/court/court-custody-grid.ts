import type { GridColumn } from '@ccwis/design/angular';
import { actionColumn } from './court-grid';
import type { CustodyView } from './court-types';

/** What the Legal Custody grid needs from its page: labels and the row actions. */
export interface CustodyGridDeps {
  readonly custodyLabel: (key: string) => string;
  readonly custodianOf: (x: CustodyView) => string;
  readonly date: (iso: string) => string;
  readonly view: (x: CustodyView) => void;
  readonly edit: (x: CustodyView) => void;
  readonly askDelete: (x: CustodyView) => void;
}

/**
 * Increment 227 (OOH-D-12): the Legal Custody grid (reference columns), with View and, for who
 * records, Edit and Delete. Increment 258 (look kit): moved out of the Court section (file size);
 * the custody in force shows its "Current" end date as a pill.
 */
export function custodyColumns(record: boolean, d: CustodyGridDeps): GridColumn<CustodyView>[] {
  const who = (x: CustodyView) => `${x.childName}, ${d.date(x.fromOn)}`;
  return [
    { key: 'case', label: 'Investigation/Case ID', value: (x) => x.caseNumber ?? '' },
    { key: 'custody', label: 'Legal custody', value: (x) => d.custodyLabel(x.custodian) },
    { key: 'custodian', label: 'Legal custodian', value: (x) => d.custodianOf(x) },
    { key: 'child', label: 'Child name', value: (x) => x.childName },
    { key: 'from', label: 'Begin date', value: (x) => d.date(x.fromOn), sortValue: (x) => x.fromOn },
    {
      key: 'to',
      label: 'End date',
      value: (x) => (x.toOn ? d.date(x.toOn) : 'Current'),
      sortValue: (x) => x.toOn ?? '9999-12-31',
      pill: (x) => (x.toOn ? null : 'success'),
    },
    actionColumn<CustodyView>('view', 'View', {
      label: () => 'View',
      ariaLabel: (x) => `View legal custody of ${who(x)}`,
      run: d.view,
    }),
    ...(record
      ? [
          actionColumn<CustodyView>('edit', 'Edit', {
            label: () => 'Edit',
            ariaLabel: (x) => `Edit legal custody of ${who(x)}`,
            run: d.edit,
          }),
          actionColumn<CustodyView>('delete', 'Delete', {
            label: () => 'Delete',
            ariaLabel: (x) => `Delete legal custody of ${who(x)}`,
            run: d.askDelete,
          }),
        ]
      : []),
  ];
}
