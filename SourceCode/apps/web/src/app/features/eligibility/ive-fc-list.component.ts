import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  type OnInit,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  AlertComponent,
  type GridColumn,
  type GridState,
  KpiGridComponent,
  type KpiTile,
  shortDate,
} from '@ccwis/design/angular';
import { CcwisApi, type IveRow } from '../../core/api/ccwis-api';
import type { IveSearch } from '../../core/api/eligibility-types';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { SessionService } from '../../core/session/session.service';
import { CodeLabels } from '../../shared/labels';
import { count, slicesBy } from '../finance/finance-look';
import { iveTone, type ListGlance, openFirst } from './elig-glance';

type Scope = 'mine' | 'to-be-assigned' | 'all';

const STATUS: Record<string, string> = {
  'to-be-assigned': 'To be assigned',
  'in-progress': 'In progress',
  submitted: 'Waiting for the IV-E supervisor',
  returned: 'Returned',
  approved: 'Approved',
  ended: 'Closed: episode ended',
};
const EMPTY: IveSearch = { clientId: '', first: '', last: '', removedOn: '', status: '', county: '' };

/**
 * The IV-E dashboard's Foster Care tab (increment 13; increment 188, IVE-FC-4 and FC-5 from FD 11
 * img14): search by Client ID, First and Last Name, Removal Date, Eligible Status and County; the
 * columns Child Name, Client ID, Case Number, Agency, Jurisdiction, Removal Date, Date of Birth,
 * Removal Age, Assigned To, Assignment Status, Eligible Status (Pending until determined), Review
 * Period. The supervisor sees To be assigned and All; the specialist the determinations assigned.
 */
@Component({
  selector: 'ccwis-ive-fc-list',
  imports: [KpiGridComponent, AlertComponent, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './ive-page.component.css',
  template: `
    <div class="tabs" role="tablist" aria-label="Which determinations">
      @for (t of tabs(); track t.key) {
        <button type="button" role="tab" [attr.aria-selected]="scope() === t.key" (click)="load(t.key)">
          {{ t.label }}
        </button>
      }
    </div>
    @if (problem(); as p) {
      <ds-alert type="error" heading="Determinations could not be loaded" [reference]="p.reference">{{
        p.message
      }}</ds-alert>
    }
    <ds-kpi-grid
      caption="Title IV-E foster care determinations"
      [tiles]="tiles"
      [compactTiles]="true"
      [status]="statusLabel"
      [exportable]="true"
      [columns]="columns"
      [rows]="rows()"
      [state]="state()"
      [emptyMessage]="
        scope() === 'to-be-assigned' ? 'Every determination has a specialist.' : 'No determinations here.'
      "
    >
      <!-- Unified pass (U-GRID): the search criteria sit in the grid toolbar; Search still loads. -->
      <form
        class="inline in-toolbar"
        toolbar
        role="search"
        aria-label="Search foster care determinations"
        (ngSubmit)="load(scope())"
      >
        <div class="ds-field">
          <label for="fc-cid">Client ID</label>
          <input id="fc-cid" name="cid" [(ngModel)]="q.clientId" />
        </div>
        <div class="ds-field">
          <label for="fc-first">First name</label>
          <input id="fc-first" name="first" [(ngModel)]="q.first" />
        </div>
        <div class="ds-field">
          <label for="fc-last">Last name</label>
          <input id="fc-last" name="last" [(ngModel)]="q.last" />
        </div>
        <div class="ds-field">
          <label for="fc-rd">Removal date</label>
          <input id="fc-rd" name="rd" type="date" [(ngModel)]="q.removedOn" />
        </div>
        <div class="ds-field">
          <label for="fc-st">Eligible status</label>
          <select id="fc-st" name="st" [(ngModel)]="q.status">
            <option value="">Any</option>
            <option value="pending">Pending</option>
            @for (o of codes.options('ive-outcome'); track o.key) {
              <option [value]="o.key">{{ o.label }}</option>
            }
          </select>
        </div>
        <div class="ds-field">
          <label for="fc-co">County</label>
          <input id="fc-co" name="co" [(ngModel)]="q.county" />
        </div>
        <button type="submit" class="ds-btn primary">Search</button>
        <button type="button" class="ds-btn" (click)="reset()">Refresh</button>
      </form>
    </ds-kpi-grid>
  `,
})
export class IveFcListComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  protected readonly codes = inject(CodeLabels);
  /** The number of determinations listed (the dashboard's "Total Cases"). */
  readonly total = output<number>();
  /** Increment 259: what the dashboard's rail shows for this tab. */
  readonly glance = output<ListGlance>();
  protected readonly scope = signal<Scope>('mine');
  protected readonly rows = signal<IveRow[]>([]);
  protected readonly state = signal<GridState>('loading');
  protected readonly problem = signal<ApiProblem | null>(null);
  protected q: IveSearch = { ...EMPTY };
  private readonly supervisor = computed(() => this.session.can('eligibility.ive.assign', 'use'));
  protected readonly tabs = computed(() =>
    this.supervisor()
      ? [
          { key: 'to-be-assigned' as Scope, label: 'To be assigned' },
          { key: 'all' as Scope, label: 'All' },
        ]
      : [{ key: 'mine' as Scope, label: 'Assigned to me' }],
  );
  /** Increment 82: KPI tiles over the list; choosing one shows its records below. */
  protected readonly tiles: KpiTile<IveRow>[] = [
    {
      key: 'unassigned',
      label: 'To be assigned',
      context: 'Need a specialist',
      match: (r) => r.status === 'to-be-assigned',
      tone: 'warning',
      icon: 'person',
    },
    {
      key: 'progress',
      label: 'In progress',
      context: 'With the specialist',
      match: (r) => r.status === 'in-progress' || r.status === 'returned',
      tone: 'info',
      icon: 'edit',
    },
    {
      key: 'submitted',
      label: 'Waiting for approval',
      context: 'With the IV-E supervisor',
      match: (r) => r.status === 'submitted',
      tone: 'info',
      icon: 'hourglass_empty',
    },
    {
      key: 'reimbursable',
      label: 'Eligible, reimbursable',
      context: 'Approved outcome',
      match: (r) => r.outcome === 'eligible-reimbursable',
      tone: 'success',
      icon: 'check_circle',
    },
    {
      key: 'ineligible',
      label: 'Not eligible',
      context: 'Approved outcome',
      match: (r) => r.outcome === 'ineligible',
      tone: 'neutral',
      icon: 'remove_circle',
    },
  ];
  protected readonly statusLabel = (r: IveRow) => STATUS[r.status] ?? r.status;
  private readonly day = (d: string | null | undefined) => (d ? shortDate(d) : '—');
  protected readonly columns: GridColumn<IveRow>[] = [
    {
      key: 'c',
      label: 'Child name',
      value: (r) => r.child?.name ?? 'Unknown',
      sortable: true,
      link: (r) => `/app/eligibility/determinations/${r.id}`,
    },
    { key: 'id', label: 'Client ID', value: (r) => r.child?.personNumber ?? '', sortable: true },
    { key: 'n', label: 'Case number', value: (r) => r.caseNumber, sortable: true },
    { key: 'ag', label: 'Child agency', value: (r) => r.agency ?? '' },
    { key: 'j', label: 'Child jurisdiction', value: (r) => r.jurisdiction ?? r.child?.county ?? '—' },
    { key: 'rd', label: 'Removal date', value: (r) => this.day(r.removedOn), sortable: true },
    { key: 'dob', label: 'Date of birth', value: (r) => this.day(r.child?.birthDate) },
    {
      key: 'age',
      label: 'Removal age',
      value: (r) => (r.removalAge ? `${r.removalAge.years} yrs ${r.removalAge.months} mos` : '—'),
    },
    {
      key: 'p',
      label: 'Determination',
      value: (r) => (r.periodNo ? `Redetermination ${r.periodNo}` : 'Initial'),
      sortable: true,
    },
    { key: 'w', label: 'Assigned to', value: (r) => r.specialist?.name || 'Not assigned', sortable: true },
    { key: 'as', label: 'Assignment status', value: (r) => r.assignmentStatus ?? '', sortable: true },
    {
      key: 's',
      label: 'Status',
      value: (r) => STATUS[r.status] ?? r.status,
      sortable: true,
      // Increment 259 (look kit): the status as a pill in its tone.
      pill: (r) => iveTone(r.status),
    },
    {
      key: 'o',
      label: 'Eligible status',
      value: (r) => (r.outcome ? this.codes.label('ive-outcome', r.outcome) : 'Pending'),
      sortable: true,
    },
    {
      key: 'rp',
      label: 'Review period',
      value: (r) =>
        r.reviewPeriod?.start
          ? `${shortDate(r.reviewPeriod.start)} – ${r.reviewPeriod.end ? shortDate(r.reviewPeriod.end) : 'N/A'}`
          : '—',
    },
  ];

  async ngOnInit(): Promise<void> {
    await this.codes.load('ive-outcome');
    await this.load(this.supervisor() ? 'to-be-assigned' : 'mine');
  }

  protected async reset(): Promise<void> {
    this.q = { ...EMPTY };
    await this.load(this.scope());
  }

  protected async load(scope: Scope): Promise<void> {
    this.scope.set(scope);
    this.state.set('loading');
    this.problem.set(null);
    try {
      const rows = await this.api.iveList(scope, { ...this.q });
      this.rows.set(rows);
      this.total.emit(rows.length);
      const open = (r: IveRow) => ['/app/eligibility/determinations', r.id];
      const n = (when: (r: IveRow) => boolean) => rows.filter(when).length;
      this.glance.emit({
        figures: [
          {
            key: 'listed',
            label: 'Determinations listed',
            value: rows.length,
            tone: 'neutral',
            icon: 'list',
          },
          { key: 'initial', label: 'Initial', value: n((r) => !r.periodNo), tone: 'info', icon: 'event' },
          {
            key: 'redet',
            label: 'Redeterminations',
            value: n((r) => !!r.periodNo),
            tone: 'info',
            icon: 'autorenew',
          },
          {
            key: 'assigned',
            label: 'With a specialist',
            value: n((r) => !!r.specialist),
            tone: 'success',
            icon: 'person',
          },
        ],
        donutLabel: 'Foster care determinations by status',
        unit: 'Determinations',
        slices: slicesBy(
          rows,
          (r) => STATUS[r.status] ?? r.status,
          (r) => iveTone(r.status),
        ),
        alerts: [
          ...(this.supervisor()
            ? openFirst(
                rows,
                (r) => r.status === 'to-be-assigned',
                'assign',
                'Determinations to assign',
                (n) => `${count(n, 'determination')} without an IV-E specialist.`,
                open,
              )
            : []),
          ...openFirst(
            rows,
            (r) => r.status === 'returned',
            'returned',
            'Determinations returned',
            (n) => `${count(n, 'determination')} sent back by the IV-E supervisor.`,
            open,
          ),
        ],
        recent: [],
      });
      this.state.set('ready');
    } catch (err) {
      this.problem.set(toProblem(err));
      this.state.set('error');
    }
  }
}
