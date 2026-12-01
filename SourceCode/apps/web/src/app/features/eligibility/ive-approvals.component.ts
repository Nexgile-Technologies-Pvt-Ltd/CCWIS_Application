import { ChangeDetectionStrategy, Component, inject, type OnInit, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  AlertComponent,
  type GridColumn,
  type GridState,
  KpiGridComponent,
  shortDate,
} from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import type { IveApprovalRow } from '../../core/api/eligibility-types';
import { count, recentOf, slicesBy } from '../finance/finance-look';
import { iveTone, type ListGlance, openFirst } from './elig-glance';
import { type ApiProblem, toProblem } from '../../core/api/api';

const PROGRAM: Record<string, string> = {
  'foster-care': 'Foster Care',
  adoption: 'Adoption',
  guardianship: 'Guardianship',
  'adoption-applicability': 'Adoption Applicability',
};
const STATUS: Record<string, string> = { review: 'Review', approved: 'Approved', rejected: 'Rejected' };

/**
 * The IV-E dashboard's Approvals tab (increment 188, IVE-FC-3 and FC-65; FD 11 img20): search by
 * Client ID and Program Type; Review / Approved / Rejected; DOWNLOAD; the columns Child Name, Client
 * ID, Requested From, Requested On, Requested To, Approval Status, Program Type and Review Period.
 * The supervisor decides on the determination's own page (link on the child's name).
 */
@Component({
  selector: 'ccwis-ive-approvals',
  imports: [KpiGridComponent, AlertComponent, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './ive-page.component.css',
  template: `
    <form class="inline block" role="search" aria-label="Search IV-E approvals" (ngSubmit)="load()">
      <div class="ds-field">
        <label for="ap-cid">Client ID</label>
        <input id="ap-cid" name="cid" [(ngModel)]="clientId" />
      </div>
      <div class="ds-field">
        <label for="ap-pt">Program type</label>
        <select id="ap-pt" name="pt" [(ngModel)]="program">
          <option value="">Any</option>
          @for (p of programs; track p[0]) {
            <option [value]="p[0]">{{ p[1] }}</option>
          }
        </select>
      </div>
      <fieldset class="ds-field">
        <legend>Approval status</legend>
        <div class="inline">
          @for (s of statuses; track s[0]) {
            <label class="check">
              <input type="radio" name="status" [value]="s[0]" [(ngModel)]="status" (change)="load()" />
              {{ s[1] }}
            </label>
          }
        </div>
      </fieldset>
      <button type="submit" class="ds-btn primary">Search</button>
    </form>
    @if (problem(); as p) {
      <ds-alert type="error" heading="Approvals could not be loaded" [reference]="p.reference">{{
        p.message
      }}</ds-alert>
    }
    <ds-kpi-grid
      caption="IV-E approvals"
      [exportable]="true"
      [columns]="columns"
      [rows]="rows()"
      [state]="state()"
      emptyMessage="No approvals here."
    />
  `,
})
export class IveApprovalsComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  readonly total = output<number>();
  /** Increment 259: what the dashboard's rail shows for this tab. */
  readonly glance = output<ListGlance>();
  protected readonly programs = Object.entries(PROGRAM);
  protected readonly statuses = Object.entries(STATUS);
  protected clientId = '';
  protected program = '';
  protected status = 'review';
  protected readonly rows = signal<IveApprovalRow[]>([]);
  protected readonly state = signal<GridState>('loading');
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly columns: GridColumn<IveApprovalRow>[] = [
    {
      key: 'c',
      label: 'Child name',
      value: (r) => r.child?.name ?? 'Unknown',
      sortable: true,
      link: (r) => `/app/eligibility/${r.link}/${r.recordId}`,
    },
    { key: 'id', label: 'Client ID', value: (r) => r.child?.personNumber ?? '', sortable: true },
    { key: 'f', label: 'Requested from', value: (r) => r.requestedFrom, sortable: true },
    { key: 'on', label: 'Requested on', value: (r) => shortDate(r.requestedOn), sortable: true },
    { key: 't', label: 'Requested to', value: (r) => r.requestedTo, sortable: true },
    {
      key: 's',
      label: 'Approval status',
      value: (r) => STATUS[r.approvalStatus] ?? r.approvalStatus,
      // Increment 259 (look kit): the status as a pill in its tone.
      pill: (r) => iveTone(r.approvalStatus),
    },
    { key: 'p', label: 'Program type', value: (r) => PROGRAM[r.program] ?? r.program, sortable: true },
    {
      key: 'rp',
      label: 'Review period',
      value: (r) =>
        r.periodStart
          ? `${shortDate(r.periodStart)} – ${r.periodEnd ? shortDate(r.periodEnd) : 'N/A'}`
          : r.periodNo
            ? `Period ${r.periodNo}`
            : 'Initial',
    },
  ];

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  protected async load(): Promise<void> {
    this.state.set('loading');
    this.problem.set(null);
    const q = new URLSearchParams({ status: this.status });
    if (this.clientId.trim()) q.set('clientId', this.clientId.trim());
    if (this.program) q.set('program', this.program);
    try {
      const rows = await this.api.iveGet<IveApprovalRow[]>(`approvals?${q.toString()}`);
      this.rows.set(rows);
      this.total.emit(rows.length);
      this.glance.emit({
        figures: [
          {
            key: 'listed',
            label: 'Approval requests listed',
            value: rows.length,
            tone: 'neutral',
            icon: 'list',
          },
          {
            key: 'redet',
            label: 'Redeterminations',
            value: rows.filter((r) => !!r.periodNo).length,
            tone: 'info',
            icon: 'autorenew',
          },
        ],
        donutLabel: 'IV-E approvals by program type',
        unit: 'Approvals',
        slices: slicesBy(rows, (r) => PROGRAM[r.program] ?? r.program),
        alerts: openFirst(
          rows,
          (r) => r.approvalStatus === 'review',
          'review',
          'Approvals to decide',
          (n) => `${count(n, 'request')} waiting for your review.`,
          (r) => ['/app/eligibility', r.link, r.recordId],
        ),
        recent: recentOf(rows, {
          key: (r) => r.recordId,
          title: (r) => `${PROGRAM[r.program] ?? r.program} request`,
          at: (r) => r.requestedOn,
          detail: (r) => `${r.requestedFrom} · ${shortDate(r.requestedOn)}`,
          link: (r) => ['/app/eligibility', r.link, r.recordId],
        }),
      });
      this.state.set('ready');
    } catch (err) {
      this.problem.set(toProblem(err));
      this.state.set('error');
    }
  }
}
