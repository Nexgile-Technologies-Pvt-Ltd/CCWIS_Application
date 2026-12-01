import { ChangeDetectionStrategy, Component, computed, inject, type OnInit, signal } from '@angular/core';
import {
  AlertComponent,
  DashboardGridComponent,
  DataGridComponent,
  DonutCardComponent,
  IconComponent,
  PageHeaderComponent,
  PriorityAlertsComponent,
  RecentActivityComponent,
  shortDate,
  KpiGridComponent,
  KpiRowComponent,
  type GridColumn,
  type KpiRowTile,
  type KpiTile,
  type Tone,
} from '@ccwis/design/angular';
import { tally } from '../../shared/list-glance';
import { UsefulLinksComponent } from '../../shared/useful-links.component';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { SessionService } from '../../core/session/session.service';
import { QaCycleFormComponent } from './qa-cycle-form.component';
import { type MyReviewRow, reviewStatus } from './qa-types';
import { qaAlerts, qaRecent, statusSlices } from './reporting-look';

interface CycleRow {
  id: string;
  name: string;
  status: string;
  sampleSize: number;
  poolSize: number | null;
  reviewCount: number;
  completedCount: number;
  createdAt: string;
}

export const CYCLE_STATUS: Record<string, string> = {
  configured: 'Criteria set',
  sampled: 'In review',
  closed: 'Closed',
};

/** Increment 260: the tone of a cycle's status pill. */
const CYCLE_TONE: Record<string, Tone> = { configured: 'neutral', sampled: 'info', closed: 'success' };

/**
 * The QA workspace (Minnesota RFP flow `mn-wf-qa-case-review`, FR6.4, FR6.5; increments 52, 163):
 * the review cycles, the reviews assigned to the user and, for the QA lead, a new cycle.
 * Increment 260 (look kit): page header with art, KPI row, status pills, and the rail (cycles by
 * status, priority alerts and recent reviews over my reviews, useful links).
 */
@Component({
  selector: 'ccwis-qa-cycles-page',
  imports: [
    AlertComponent,
    PageHeaderComponent,
    KpiGridComponent,
    KpiRowComponent,
    DataGridComponent,
    DashboardGridComponent,
    DonutCardComponent,
    IconComponent,
    PriorityAlertsComponent,
    RecentActivityComponent,
    QaCycleFormComponent,
    UsefulLinksComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-page-header
      title="QA case reviews"
      subtitle="Samples of cases reviewed against practice standards."
      [crumbs]="[{ label: 'Workspace', link: '/app/home' }, { label: 'QA case reviews' }]"
      art="documents"
    >
      @if (canManage()) {
        <button type="button" class="ds-btn primary" (click)="startCycle()">
          <ds-icon name="add" [size]="18" /> New cycle
        </button>
      }
    </ds-page-header>
    @if (problem(); as p) {
      <ds-alert type="error" heading="That did not work" [reference]="p.reference">
        @for (d of p.details; track $index) {
          <p>{{ d.message }}</p>
        } @empty {
          <p>{{ p.message }}</p>
        }
      </ds-alert>
    }
    <ds-dashboard-grid railLabel="QA at a glance">
      <!-- Increment 199: figures only once the lists have loaded (a failure is not zero). -->
      @if (listed()) {
        <ds-kpi-row
          kpis
          fit
          [label]="canReview() ? 'My reviews at a glance' : 'Cycles at a glance'"
          [tiles]="figures()"
        />
      }
      @if (canReview()) {
        <section class="ds-card ds-banded" aria-labelledby="qam-h">
          <header><h2 id="qam-h">My reviews</h2></header>
          <div class="ds-card-body">
            <ds-data-grid
              caption="Reviews assigned to me"
              [columns]="mineColumns"
              [rows]="mine()"
              [status]="mineStatus"
              emptyMessage="No review is assigned to you."
            />
          </div>
        </section>
      }
      <section class="ds-card ds-banded list" aria-labelledby="qac-h">
        <header><h2 id="qac-h">Cycles</h2></header>
        <div class="ds-card-body">
          <ds-kpi-grid
            caption="Review cycles"
            [tiles]="cycleTiles"
            [compactTiles]="true"
            [columns]="cycleColumns"
            [rows]="cycles()"
            [status]="cycleStatus"
            [exportable]="true"
            emptyMessage="No review cycle yet."
          />
        </div>
      </section>
      @if (canManage()) {
        <ccwis-qa-cycle-form (created)="load()" />
      }
      <div rail class="ds-rail-stack">
        @if (listed()) {
          <ds-donut-card
            heading="Cycles by status"
            label="Review cycles by status"
            unit="Cycles"
            [slices]="slices()"
          />
          @if (canReview()) {
            <ds-priority-alerts [alerts]="alerts()" />
            <ds-recent-activity
              heading="My recent reviews"
              [items]="recent()"
              empty="No review is assigned to you."
            />
          }
        }
        <ccwis-useful-links />
      </div>
    </ds-dashboard-grid>
  `,
  styles: '.list { overflow: visible; }',
  styleUrl: '../finance/finance.css',
})
export class QaCyclesPageComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  protected readonly cycles = signal<CycleRow[]>([]);
  protected readonly mine = signal<MyReviewRow[]>([]);
  /** Increment 260: both lists loaded, so the figures are real. */
  protected readonly listed = signal(false);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly label = (s: string) => CYCLE_STATUS[s] ?? s;
  private readonly tone = (s: string): Tone => CYCLE_TONE[s] ?? 'neutral';
  protected readonly canManage = computed(() => this.session.can('reporting.qa-review.manage', 'use'));
  protected readonly canReview = computed(() => this.session.can('reporting.qa-review.use', 'use'));
  /** Increment 196: the figures over my reviews; without reviews of one's own, over the cycles. */
  protected readonly figures = computed<KpiRowTile[]>(() =>
    this.canReview()
      ? tally(this.mine(), { label: 'Assigned to me', icon: 'assignment_ind' }, [
          {
            key: 'todo',
            label: 'To complete',
            icon: 'edit_note',
            tone: 'info',
            when: (r) => r.status === 'assigned',
          },
          {
            key: 'ret',
            label: 'Sent back',
            icon: 'undo',
            tone: 'warning',
            when: (r) => r.status === 'returned',
          },
          {
            key: 'wait',
            label: 'Awaiting approval',
            icon: 'hourglass_empty',
            when: (r) => r.status === 'submitted',
          },
        ])
      : tally(this.cycles(), { label: 'Cycles', icon: 'assessment' }, [
          {
            key: 'open',
            label: 'In review',
            icon: 'assessment',
            tone: 'info',
            when: (c) => c.status === 'sampled',
          },
          { key: 'draft', label: 'Not yet sampled', icon: 'edit', when: (c) => c.status === 'configured' },
          {
            key: 'closed',
            label: 'Closed',
            icon: 'check_circle',
            tone: 'success',
            when: (c) => c.status === 'closed',
          },
        ]),
  );
  protected readonly slices = computed(() =>
    statusSlices(
      this.cycles(),
      (c) => c.status,
      (s) => ({ label: this.label(s), tone: this.tone(s) }),
    ),
  );
  protected readonly alerts = computed(() => qaAlerts(this.mine()));
  protected readonly recent = computed(() => qaRecent(this.mine(), reviewStatus));

  /** Increment 82: the cycles on the shared grid, with KPI tiles. */
  protected readonly cycleStatus = (c: CycleRow) => this.label(c.status);
  protected readonly cycleTiles: KpiTile<CycleRow>[] = [
    {
      key: 'open',
      label: 'In review',
      context: 'Sampled, reviews under way',
      match: (c) => c.status === 'sampled',
      tone: 'info',
      icon: 'assessment',
    },
    {
      key: 'draft',
      label: 'Not yet sampled',
      context: 'Criteria set',
      match: (c) => c.status === 'configured',
      tone: 'neutral',
      icon: 'edit',
    },
    {
      key: 'closed',
      label: 'Closed',
      context: 'Findings shared',
      match: (c) => c.status === 'closed',
      tone: 'success',
      icon: 'check_circle',
    },
  ];
  protected readonly cycleColumns: GridColumn<CycleRow>[] = [
    { key: 'name', label: 'Cycle', value: (c) => c.name, link: (c) => `/app/reporting/qa/${c.id}` },
    {
      key: 'status',
      label: 'Status',
      value: (c) => this.label(c.status),
      pill: (c) => this.tone(c.status),
    },
    {
      key: 'sample',
      label: 'Sample',
      align: 'end',
      value: (c) => `${c.reviewCount || c.sampleSize}${c.poolSize !== null ? ' of ' + c.poolSize : ''}`,
      sortValue: (c) => c.reviewCount || c.sampleSize,
    },
    {
      key: 'done',
      label: 'Approved',
      value: (c) => `${c.completedCount} of ${c.reviewCount}`,
      sortValue: (c) => c.completedCount,
    },
    { key: 'created', label: 'Created', value: (c) => shortDate(c.createdAt), sortValue: (c) => c.createdAt },
  ];

  /** Increment 163: the reviews assigned to me. */
  protected readonly mineStatus = (r: MyReviewRow) => reviewStatus(r.status).label;
  protected readonly mineColumns: GridColumn<MyReviewRow>[] = [
    {
      key: 'case',
      label: 'Case',
      value: (r) => r.caseNumber,
      link: (r) => `/app/reporting/qa/reviews/${r.id}`,
    },
    { key: 'cycle', label: 'Cycle', value: (r) => r.cycleName },
    {
      key: 'status',
      label: 'Status',
      value: (r) => reviewStatus(r.status).label,
      pill: (r) => reviewStatus(r.status).tone,
    },
    {
      key: 'assigned',
      label: 'Assigned',
      value: (r) => (r.assignedAt ? shortDate(r.assignedAt) : ''),
      sortValue: (r) => r.assignedAt ?? '',
    },
  ];

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  /** Increment 260: the header's primary action moves to the new cycle's first field. */
  protected startCycle(): void {
    const el = document.getElementById('qa-name');
    el?.scrollIntoView({ block: 'center' });
    el?.focus();
  }

  protected async load(): Promise<void> {
    try {
      this.cycles.set(await this.api.reportingGet<CycleRow[]>('qa/cycles'));
      if (this.canReview()) this.mine.set(await this.api.reportingGet<MyReviewRow[]>('qa/reviews/mine'));
      this.listed.set(true);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }
}
