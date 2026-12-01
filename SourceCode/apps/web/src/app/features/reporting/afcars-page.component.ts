import { ChangeDetectionStrategy, Component, computed, inject, type OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  AlertComponent,
  DashboardGridComponent,
  DonutCardComponent,
  type GridColumn,
  IconComponent,
  KpiGridComponent,
  KpiRowComponent,
  type KpiTile,
  PageHeaderComponent,
  type PriorityAlert,
  PriorityAlertsComponent,
  RecentActivityComponent,
  shortDate,
} from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { agencyToday, SessionService } from '../../core/session/session.service';
import { UsefulLinksComponent } from '../../shared/useful-links.component';
import { jumpTo } from '../../shared/section-jump';
import { tally } from '../../shared/list-glance';
import { plural } from '../../shared/list-figures';
import { AfcarsRetiredComponent } from './afcars-retired.component';
import { fileListAlerts, fileRecent, statusSlices } from './reporting-look';

export interface AfcarsRunRow {
  id: string;
  periodStart: string;
  periodEnd: string;
  status: string;
  recordCount: number;
  meetsStandard: boolean;
  createdAt: string;
}

/** Labels of the AFCARS run workflow states (reporting.afcars-run). */
export const AFCARS_STATUS: Record<
  string,
  { label: string; tone: 'info' | 'success' | 'warning' | 'neutral' }
> = {
  generated: { label: 'Generated', tone: 'info' },
  submitted: { label: 'Waiting for approval', tone: 'warning' },
  returned: { label: 'Returned', tone: 'warning' },
  approved: { label: 'Approved for transmission', tone: 'success' },
  superseded: { label: 'Replaced', tone: 'neutral' },
};

/** The current report period and the two before it, newest first (45 CFR 1355.43(a)). */
export function recentPeriods(today: string): { start: string; label: string }[] {
  const [y, m] = today.split('-').map(Number) as [number, number];
  let start = m >= 10 ? `${y}-10-01` : m >= 4 ? `${y}-04-01` : `${y - 1}-10-01`;
  const out: { start: string; label: string }[] = [];
  for (let i = 0; i < 3; i++) {
    const [sy, sm] = start.split('-').map(Number) as [number, number];
    out.push({
      start,
      label: sm === 10 ? `October ${sy} – March ${sy + 1}` : `April – September ${sy}`,
    });
    start = sm === 10 ? `${sy}-04-01` : `${sy - 1}-10-01`;
  }
  return out;
}

/** Increment 260: the status tiles over the files grid (one per workflow state that needs a look). */
export const FILE_TILES: KpiTile<{ status: string }>[] = [
  {
    key: 'gen',
    label: 'Generated',
    context: 'Not sent yet',
    match: (r) => r.status === 'generated',
    tone: 'info',
    icon: 'description',
  },
  {
    key: 'wait',
    label: 'Waiting for approval',
    context: 'Sent to the approver',
    match: (r) => r.status === 'submitted',
    tone: 'warning',
    icon: 'hourglass_empty',
  },
  {
    key: 'ret',
    label: 'Returned',
    context: 'Sent back to correct',
    match: (r) => r.status === 'returned',
    tone: 'warning',
    icon: 'undo',
  },
  {
    key: 'ok',
    label: 'Approved',
    context: 'Ready to transmit',
    match: (r) => r.status === 'approved',
    tone: 'success',
    icon: 'check_circle',
  },
];

/**
 * Federal reporting (increment 31): AFCARS out-of-home care files by report period. The data lead
 * generates a file, works its errors in the source records, regenerates, and sends it for approval.
 * Increment 260 (look kit): page header with art, KPI row, status tiles and pills on the files
 * grid, and the rail (files by status, priority alerts, recent files, useful links).
 */
@Component({
  selector: 'ccwis-afcars-page',
  imports: [
    FormsModule,
    AlertComponent,
    PageHeaderComponent,
    AfcarsRetiredComponent,
    DashboardGridComponent,
    DonutCardComponent,
    IconComponent,
    KpiGridComponent,
    KpiRowComponent,
    PriorityAlertsComponent,
    RecentActivityComponent,
    UsefulLinksComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-page-header
      title="AFCARS"
      subtitle="Adoption and Foster Care Analysis and Reporting System: the out-of-home care file for each six-month report period"
      [crumbs]="[{ label: 'Workspace', link: '/app/home' }, { label: 'AFCARS' }]"
      art="documents"
    >
      @if (canGenerate()) {
        <button type="button" class="ds-btn primary" (click)="startGenerate()">
          <ds-icon name="add" [size]="18" /> Generate a file
        </button>
      }
    </ds-page-header>
    <div aria-live="polite">
      @if (notice()) {
        <ds-alert type="success">{{ notice() }}</ds-alert>
      }
    </div>
    @if (problem(); as p) {
      <ds-alert type="error" heading="That did not work" [reference]="p.reference">
        <p>{{ p.message }}</p>
        @for (d of p.details; track $index) {
          <p>{{ d.message }}</p>
        }
      </ds-alert>
    }
    <ds-dashboard-grid railLabel="AFCARS at a glance">
      <!-- Increment 199: figures only once the list has loaded (a failure is not zero). -->
      @if (listed()) {
        <ds-kpi-row kpis fit label="AFCARS files at a glance" [tiles]="figures()" />
      }
      @if (canGenerate()) {
        <section class="ds-card ds-banded" aria-labelledby="gen-h">
          <header><h2 id="gen-h">Generate a file</h2></header>
          <div class="ds-card-body">
            <p>
              Generating replaces any earlier file for the period that has not been sent. Records are built
              from the case data; fix errors in the source records, then generate again.
            </p>
            <form class="month" (ngSubmit)="generate()">
              <div class="ds-field">
                <label for="af-period">Report period</label>
                <select id="af-period" name="period" [(ngModel)]="period">
                  @for (o of periods; track o.start) {
                    <option [value]="o.start">{{ o.label }}</option>
                  }
                </select>
              </div>
              <button type="submit" class="ds-btn primary" [disabled]="busy()">Generate the file</button>
            </form>
          </div>
        </section>
      }
      <section class="ds-card ds-banded list" aria-labelledby="runs-h">
        <header><h2 id="runs-h">Files</h2></header>
        <div class="ds-card-body">
          <ds-kpi-grid
            caption="AFCARS files"
            [tiles]="tiles"
            [compactTiles]="true"
            [columns]="runColumns"
            [rows]="runs()"
            [state]="listed() ? 'ready' : problem() ? 'error' : 'loading'"
            [status]="runStatusLabel"
            [exportable]="true"
            emptyMessage="No AFCARS file has been generated yet."
          />
        </div>
      </section>
      @if (canGenerate()) {
        <ccwis-afcars-retired (counted)="retired.set($event)" />
      }
      <div rail class="ds-rail-stack">
        @if (listed()) {
          <ds-donut-card
            heading="Files by status"
            label="AFCARS files by status"
            unit="Files"
            [slices]="slices()"
          />
          <ds-priority-alerts [alerts]="alerts()" (chosen)="jump($event)" />
          <ds-recent-activity heading="Recent files" [items]="recent()" empty="No AFCARS file yet." />
        }
        <ccwis-useful-links />
      </div>
    </ds-dashboard-grid>
  `,
  styles: '.list { overflow: visible; }',
  styleUrl: '../finance/finance.css',
})
export class AfcarsPageComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  protected readonly runs = signal<AfcarsRunRow[]>([]);
  /** Increment 199: the list loaded, so its figures are real (not zeros after a failure). */
  protected readonly listed = signal(false);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  /** Increment 260: removals on a retired reason, once that list has loaded (null before). */
  protected readonly retired = signal<number | null>(null);
  protected readonly date = shortDate;
  protected readonly jump = jumpTo;
  protected readonly tiles = FILE_TILES;
  protected readonly status = (s: string) => AFCARS_STATUS[s] ?? { label: s, tone: 'info' as const };
  protected readonly canGenerate = computed(() => this.session.can('reporting.afcars.use', 'use'));
  protected readonly periods = recentPeriods(agencyToday());
  protected period = this.periods[0]!.start;
  protected readonly figures = computed(() =>
    tally(this.runs(), { label: 'Files', icon: 'description' }, [
      {
        key: 'wait',
        label: 'Awaiting approval',
        icon: 'hourglass_empty',
        tone: 'warning',
        when: (r) => r.status === 'submitted',
      },
      { key: 'ret', label: 'Sent back', icon: 'undo', tone: 'warning', when: (r) => r.status === 'returned' },
      {
        key: 'over',
        label: 'Above error threshold',
        icon: 'error',
        tone: 'error',
        when: (r) => r.status !== 'superseded' && !r.meetsStandard,
      },
      {
        key: 'ok',
        label: 'Ready to transmit',
        icon: 'check_circle',
        tone: 'success',
        when: (r) => r.status === 'approved',
      },
    ]),
  );
  protected readonly slices = computed(() => statusSlices(this.runs(), (r) => r.status, this.status));
  protected readonly recent = computed(() => fileRecent(this.runs(), '/app/reporting/afcars', this.status));
  protected readonly alerts = computed<PriorityAlert[]>(() => {
    const n = this.retired() ?? 0;
    return [
      ...fileListAlerts(this.runs(), '/app/reporting/afcars', Date.now(), {
        title: 'Over the error threshold',
      }),
      ...(n
        ? [
            {
              key: 'ret-h',
              title: 'Removals on a retired reason',
              detail: `${plural(n, 'removal')} to correct before the next file.`,
            },
          ]
        : []),
    ];
  });

  /** Increment 82: the files on the shared grid; increment 260: the status as a pill. */
  protected readonly runStatusLabel = (r: { status: string }) => this.status(r.status).label;
  protected readonly runColumns: GridColumn<AfcarsRunRow>[] = [
    {
      key: 'period',
      label: 'Report period',
      value: (r) => `${shortDate(r.periodStart)} to ${shortDate(r.periodEnd)}`,
      sortValue: (r) => r.periodStart,
      link: (r) => `/app/reporting/afcars/${r.id}`,
    },
    {
      key: 'status',
      label: 'Status',
      value: (r) => this.status(r.status).label,
      pill: (r) => this.status(r.status).tone,
    },
    {
      key: 'records',
      label: 'Records',
      align: 'end',
      value: (r) => String(r.recordCount),
      sortValue: (r) => r.recordCount,
    },
    {
      key: 'quality',
      label: 'Data quality',
      value: (r) => (r.meetsStandard ? 'Within the error threshold' : 'Over the threshold for some elements'),
    },
    {
      key: 'created',
      label: 'Generated',
      value: (r) => shortDate(r.createdAt),
      sortValue: (r) => r.createdAt,
    },
  ];
  async ngOnInit(): Promise<void> {
    await this.load();
  }

  /** Increment 260: the header's primary action moves to the period choice of "Generate a file". */
  protected startGenerate(): void {
    const el = document.getElementById('af-period');
    el?.scrollIntoView({ block: 'center' });
    el?.focus();
  }

  private async load(): Promise<void> {
    try {
      this.runs.set(await this.api.reportingGet<AfcarsRunRow[]>('afcars/runs'));
      this.listed.set(true);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected async generate(): Promise<void> {
    this.problem.set(null);
    this.notice.set('');
    this.busy.set(true);
    try {
      const r = (await this.api.reportingPost('afcars/runs', { periodStart: this.period })) as AfcarsRunRow;
      await this.load();
      this.notice.set(`File generated with ${r.recordCount} record${r.recordCount === 1 ? '' : 's'}.`);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
