import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type OnInit,
  signal,
  viewChild,
} from '@angular/core';
import {
  AlertComponent,
  DashboardGridComponent,
  DataGridComponent,
  DonutCardComponent,
  type GridColumn,
  type GridState,
  KpiRowComponent,
  type KpiRowTile,
  PageHeaderComponent,
  SectionCardComponent,
  shortDateTime,
  type Tone,
} from '@ccwis/design/angular';
import {
  CcwisApi,
  type WorkerWorkload,
  type WorkloadDueRow,
  type WorkloadItemRow,
} from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { AssignCaseDialogComponent } from '../../shared/assign-case-dialog.component';
import { CodeLabels, statusOf } from '../../shared/labels';
import { UsefulLinksComponent } from '../../shared/useful-links.component';
import {
  itemSlices,
  KIND_LABEL,
  scoreText,
  standardText,
  subKindLabel,
  WORKLOAD_CODE_TABLES,
} from './workload-labels';
import { WorkloadReassignDialogComponent } from './workload-reassign-dialog.component';

const DUE_LABEL: Record<WorkloadDueRow['state'], string> = {
  overdue: 'Overdue',
  'due-soon': 'Due soon',
  later: 'Later',
};
/** Increment 257: the due state's pill tone (the words say it). */
const DUE_TONE: Record<WorkloadDueRow['state'], Tone> = {
  overdue: 'error',
  'due-soon': 'warning',
  later: 'info',
};

/**
 * Increment 165: one team member's open items (workload drill-down; model2 `sup-workload` "Reassign
 * case") with their weight and next due date, and every open due date they own. A CPS case still
 * with the supervisor opens Assign Case (increment 145); another open CPS or service case opens
 * Reassign. A placement moves with its case; an intake report is not reassigned here.
 * Increment 257 (look kit rollout): the header drawing, the figures as KPI tiles, status and due
 * pills in the grids, and a rail with the open items by type (donut) and the Useful links.
 */
@Component({
  selector: 'ccwis-workload-worker',
  imports: [
    PageHeaderComponent,
    AlertComponent,
    DashboardGridComponent,
    DataGridComponent,
    DonutCardComponent,
    KpiRowComponent,
    SectionCardComponent,
    UsefulLinksComponent,
    AssignCaseDialogComponent,
    WorkloadReassignDialogComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-page-header
      [title]="name()"
      subtitle="Open items and due dates. Reassign a case from its row."
      [crumbs]="[
        { label: 'Workspace', link: '/app/home' },
        { label: 'My Team', link: '/app/work/workload' },
        { label: name() },
      ]"
      art="calendar"
    />
    <div aria-live="polite">
      @if (notice()) {
        <ds-alert type="success">{{ notice() }}</ds-alert>
      }
    </div>
    @if (problem(); as p) {
      <ds-alert type="error" heading="The workload could not be loaded" [reference]="p.reference">
        {{ p.message }}
      </ds-alert>
    }
    @if (view(); as v) {
      <dl class="ds-card facts">
        <div>
          <dt>Role</dt>
          <dd>{{ v.worker.roles.join(', ') || '—' }}</dd>
        </div>
        <div>
          <dt>Team</dt>
          <dd>{{ v.worker.unit ?? '—' }}</dd>
        </div>
      </dl>
    }
    <!-- Increment 197: the figures (the same names and values as before); 257: as KPI tiles. -->
    <ds-dashboard-grid railLabel="Workload at a glance">
      @if (view()) {
        <ds-kpi-row kpis fit label="Workload figures" [tiles]="glance()" />
      }
      <ds-section-card heading="Open items" [count]="view()?.items?.length ?? null">
        <ds-data-grid
          caption="Open items"
          [columns]="itemColumns"
          [rows]="view()?.items ?? []"
          [state]="state()"
          [filterable]="false"
          emptyMessage="No open items."
        />
      </ds-section-card>
      <ds-section-card heading="Due dates" [count]="view()?.due?.length ?? null">
        <ds-data-grid
          caption="Due dates"
          [columns]="dueColumns"
          [rows]="view()?.due ?? []"
          [state]="state()"
          [status]="dueState"
          [filterable]="false"
          emptyMessage="Nothing is due."
        />
      </ds-section-card>
      <div rail class="ds-rail-stack">
        @if (view() && slices().length) {
          <ds-donut-card
            heading="Open items by type"
            label="Open items by type"
            unit="Open items"
            [slices]="slices()"
          />
        }
        <ccwis-useful-links />
      </div>
    </ds-dashboard-grid>
    <ccwis-assign-case-dialog [afterApproval]="false" (done)="moved($event)" />
    <ccwis-workload-reassign-dialog (done)="moved($event)" />
  `,
  styles: `
    .facts {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2) var(--space-6);
      padding: var(--space-3) var(--space-4);
      margin: 0 0 var(--density-gap);
    }
    .facts div {
      display: flex;
      gap: var(--space-2);
    }
    .facts dt {
      font-weight: 600;
    }
    .facts dd {
      margin: 0;
    }
  `,
})
export class WorkloadWorkerComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly codes = inject(CodeLabels);
  /** Route parameter. */
  readonly userId = input.required<string>();
  private readonly assign = viewChild.required(AssignCaseDialogComponent);
  private readonly reassign = viewChild.required(WorkloadReassignDialogComponent);

  protected readonly view = signal<WorkerWorkload | null>(null);
  protected readonly state = signal<GridState>('loading');
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  protected readonly name = computed(() => this.view()?.worker.displayName ?? 'Worker');
  protected readonly score = computed(() => {
    const w = this.view()?.worker;
    return w ? scoreText(w) : '';
  });
  protected readonly standard = computed(() => {
    const w = this.view()?.worker;
    return w ? standardText(w) : '';
  });
  protected readonly dueState = (d: WorkloadDueRow) => DUE_LABEL[d.state];
  /** Increment 197: the worker's figures, with the names the facts list used. */
  /** Increment 257: the donut, the open items by type. */
  protected readonly slices = computed(() => itemSlices(this.view()?.items ?? []));
  protected readonly glance = computed<KpiRowTile[]>(() => {
    const w = this.view()?.worker;
    if (!w) return [];
    return [
      { key: 'i', label: 'Open items', value: w.openItems, tone: 'neutral', icon: 'folder_open' },
      { key: 'sc', label: 'Score of standard', value: this.score(), tone: 'info', icon: 'insights' },
      {
        key: 'st',
        label: 'Caseload status',
        value: this.standard(),
        tone: w.status === 'over' ? 'warning' : w.status === 'within' ? 'success' : 'neutral',
        icon: w.status === 'over' ? 'warning' : 'groups',
      },
      {
        key: 'o',
        label: 'Overdue',
        value: w.overdue,
        tone: w.overdue ? 'error' : 'success',
        icon: w.overdue ? 'error' : 'check_circle',
      },
      { key: 'd', label: 'Due soon', value: w.dueSoon, tone: 'warning', icon: 'schedule' },
      {
        key: 'a',
        label: 'Pending approvals',
        value: w.pendingApprovals,
        tone: 'neutral',
        icon: 'verified_user',
      },
    ];
  });

  protected readonly itemColumns: GridColumn<WorkloadItemRow>[] = [
    { key: 'n', label: 'Number', value: (i) => i.number, link: (i) => i.link },
    { key: 'k', label: 'Type', value: (i) => KIND_LABEL[i.kind] ?? i.kind },
    {
      key: 'p',
      label: 'Program or response',
      value: (i) => subKindLabel(this.codes, i.kind, i.subKind),
    },
    {
      key: 's',
      label: 'Status',
      value: (i) => statusOf(i.status).label,
      pill: (i) => statusOf(i.status).tone,
    },
    {
      key: 'o',
      label: 'Opened',
      value: (i) => (i.openedAt ? shortDateTime(i.openedAt) : '—'),
      sortValue: (i) => i.openedAt ?? '',
    },
    { key: 'w', label: 'Weight', value: (i) => String(i.weight), sortValue: (i) => i.weight },
    {
      key: 'd',
      label: 'Next due',
      value: (i) => (i.nextDueAt ? shortDateTime(i.nextDueAt) : '—'),
      sortValue: (i) => i.nextDueAt ?? '9999',
    },
    {
      key: 'od',
      label: 'Overdue',
      value: (i) => String(i.overdue),
      sortValue: (i) => i.overdue,
      pill: (i) => (i.overdue ? 'error' : null),
    },
    {
      key: 'a',
      label: 'Action',
      value: () => '',
      action: {
        label: (i) => (i.move === 'assign-investigation' ? 'Assign' : 'Reassign'),
        ariaLabel: (i) =>
          i.move
            ? `${i.move === 'assign-investigation' ? 'Assign' : 'Reassign'} ${i.number}`
            : `Reassign ${i.number}: ${i.kind === 'placement' ? 'moves with its case' : 'not available here'}`,
        disabled: (i) => i.move === null,
        run: (i) => this.move(i),
      },
    },
  ];

  protected readonly dueColumns: GridColumn<WorkloadDueRow>[] = [
    { key: 'l', label: 'What', value: (d) => d.label },
    { key: 'r', label: 'Record', value: (d) => d.number ?? 'Open record', link: (d) => d.link },
    { key: 'd', label: 'Due', value: (d) => shortDateTime(d.dueAt), sortValue: (d) => d.dueAt },
    { key: 's', label: 'State', value: (d) => DUE_LABEL[d.state], pill: (d) => DUE_TONE[d.state] },
  ];

  ngOnInit(): void {
    void this.codes.load(...WORKLOAD_CODE_TABLES).catch(() => undefined);
    void this.load();
  }

  protected async moved(message: string): Promise<void> {
    await this.load();
    this.notice.set(message);
  }

  private move(i: WorkloadItemRow): void {
    const w = this.view()?.worker;
    if (!w || !i.move) return;
    this.notice.set('');
    if (i.move === 'assign-investigation') void this.assign().open('investigation', i.recordId);
    else
      void this.reassign().open(i.move === 'reassign-service' ? 'service' : 'investigation', i, {
        id: w.userId,
        name: w.displayName,
      });
  }

  private async load(): Promise<void> {
    this.state.set('loading');
    this.problem.set(null);
    try {
      this.view.set(await this.api.workerWorkload(this.userId()));
      this.state.set('ready');
    } catch (err) {
      this.problem.set(toProblem(err));
      this.state.set('error');
    }
  }
}
