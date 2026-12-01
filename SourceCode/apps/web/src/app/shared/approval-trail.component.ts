import { ChangeDetectionStrategy, Component, effect, inject, input, signal } from '@angular/core';
import { DataGridComponent, type GridColumn, type GridState, shortDateTime } from '@ccwis/design/angular';
import { toProblem } from '../core/api/api';
import type { ApprovalTrailRow, ApprovalTrailSubject } from '../core/api/approval-trail-types';
import { CcwisApi } from '../core/api/ccwis-api';
import { trailError, trailStatus, trailText, trailTone } from './approval-trail';

/** Increment 231: the trail grid's columns (requested on and by, status, decided on and by, why). */
export const TRAIL_COLUMNS: readonly GridColumn<ApprovalTrailRow>[] = [
  { key: 'title', label: 'Request', value: (r) => r.title },
  {
    key: 'requestedAt',
    label: 'Requested on',
    value: (r) => shortDateTime(r.requestedAt),
    sortValue: (r) => r.requestedAt,
  },
  { key: 'requestedBy', label: 'Requested by', value: (r) => r.requestedByName },
  { key: 'assignedTo', label: 'Sent to', value: (r) => r.assignedToName ?? 'Any supervisor', hidden: true },
  {
    key: 'status',
    label: 'Status',
    value: (r) => trailStatus(r.status),
    pill: (r) => trailTone(r.status),
  },
  {
    key: 'decidedAt',
    label: 'Approved or returned on',
    value: (r) => (r.decidedAt ? shortDateTime(r.decidedAt) : '—'),
    sortValue: (r) => r.decidedAt ?? '',
  },
  { key: 'decidedBy', label: 'Approved or returned by', value: (r) => r.decidedByName ?? '—' },
  { key: 'justification', label: 'Justification', value: (r) => trailText(r, 'justification') },
  { key: 'note', label: 'Reason', value: (r) => trailText(r, 'note') },
];

/**
 * Increment 231 (OOH-D-32): an approval trail as a grid, from rows the host already has (the
 * design-system example, or a host that loads them itself). The grid's scroll region is a focusable,
 * named region, so a keyboard user can scroll the columns on a phone.
 */
@Component({
  selector: 'ccwis-approval-trail-grid',
  imports: [DataGridComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-data-grid
      [caption]="caption()"
      [columns]="columns"
      [rows]="rows()"
      [state]="state()"
      [filterable]="false"
      [emptyMessage]="emptyMessage()"
      [errorMessage]="errorMessage()"
      storageKey="approval-trail"
    />
  `,
})
export class ApprovalTrailGridComponent {
  readonly rows = input<readonly ApprovalTrailRow[]>([]);
  readonly caption = input('Approval trail');
  readonly state = input<GridState>('ready');
  readonly emptyMessage = input('Nothing has been sent for approval yet.');
  readonly errorMessage = input(trailError(500));
  protected readonly columns = TRAIL_COLUMNS;
}

/**
 * Increment 231 (OOH-D-32): the approval trail of one placement or living arrangement, loaded from
 * `GET approvals/subjects/:subjectType/:subjectId/trail`. The server decides who may read it (the
 * service case's read rule); a refusal shows in words. Embedded by the placement rows (228) and the
 * living-arrangement rows (229):
 *
 *   <ccwis-approval-trail subjectType="casework.placement" [subjectId]="p.id" [reload]="decided()" />
 *
 * Inputs: `subjectType` and `subjectId` (required); `caption` (the grid's accessible name, default
 * "Approval trail"; give each embedded trail its own, e.g. "Approval trail of the placement with SYN
 * Home"); `reload` (bump after a submit or decision to load it again); `emptyMessage`.
 */
@Component({
  selector: 'ccwis-approval-trail',
  imports: [ApprovalTrailGridComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ccwis-approval-trail-grid
      [rows]="rows()"
      [state]="state()"
      [caption]="caption()"
      [emptyMessage]="emptyMessage()"
      [errorMessage]="error()"
    />
  `,
})
export class ApprovalTrailComponent {
  private readonly api = inject(CcwisApi);
  readonly subjectType = input.required<ApprovalTrailSubject>();
  readonly subjectId = input.required<string>();
  readonly caption = input('Approval trail');
  readonly reload = input(0);
  readonly emptyMessage = input('Nothing has been sent for approval yet.');

  protected readonly rows = signal<readonly ApprovalTrailRow[]>([]);
  protected readonly state = signal<GridState>('loading');
  protected readonly error = signal(trailError(500));
  private request = 0;

  constructor() {
    effect(() => {
      const type = this.subjectType();
      const id = this.subjectId();
      this.reload();
      void this.load(type, id);
    });
  }

  private async load(type: string, id: string): Promise<void> {
    const mine = ++this.request;
    this.state.set('loading');
    try {
      const rows = await this.api.approvalTrail(type, id);
      if (mine !== this.request) return;
      this.rows.set(rows);
      this.state.set('ready');
    } catch (err) {
      if (mine !== this.request) return;
      this.rows.set([]);
      this.error.set(trailError(toProblem(err).status));
      this.state.set('error');
    }
  }
}
