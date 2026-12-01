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
  PageHeaderComponent,
  PriorityAlertsComponent,
  RecentActivityComponent,
  shortDate,
  WorkQueueComponent,
} from '@ccwis/design/angular';
import { tally } from '../../shared/list-glance';
import { UsefulLinksComponent } from '../../shared/useful-links.component';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { agencyToday, SessionService } from '../../core/session/session.service';
import { AFCARS_STATUS, FILE_TILES, recentPeriods } from './afcars-page.component';
import {
  dueGroups,
  fileListAlerts,
  fileQueueView,
  fileRecent,
  filesToSend,
  statusSlices,
} from './reporting-look';

export interface NytdRunRow {
  id: string;
  periodStart: string;
  periodEnd: string;
  dueOn: string;
  status: string;
  recordCount: number;
  populationCounts: { served?: number; baseline?: number; followup?: number };
  meetsStandard: boolean;
  createdAt: string;
}

/** The NYTD run states share the AFCARS run labels (the same workflow shape). */
export const nytdStatus = (s: string) => AFCARS_STATUS[s] ?? { label: s, tone: 'info' as const };

const BASE = '/app/reporting/nytd';

/**
 * NYTD files (45 CFR 1356.80–1356.86; increment 159): one per six-month report period with the
 * served, baseline and follow-up youth. The data lead generates a file, works its element errors in
 * the person records, regenerates, and sends it for approval.
 * Increment 260 (look kit): page header with art, KPI row, the files still to send grouped Overdue
 * / Coming up by their due date, status tiles and pills on the files grid, and the rail.
 */
@Component({
  selector: 'ccwis-nytd-page',
  imports: [
    FormsModule,
    AlertComponent,
    PageHeaderComponent,
    DashboardGridComponent,
    DonutCardComponent,
    IconComponent,
    KpiGridComponent,
    KpiRowComponent,
    PriorityAlertsComponent,
    RecentActivityComponent,
    UsefulLinksComponent,
    WorkQueueComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-page-header
      title="NYTD"
      subtitle="National Youth in Transition Database: independent living services and youth outcomes for each six-month report period"
      [crumbs]="[{ label: 'Workspace', link: '/app/home' }, { label: 'NYTD' }]"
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
      </ds-alert>
    }
    <ds-dashboard-grid railLabel="NYTD at a glance">
      <!-- Increment 199: figures only once the list has loaded (a failure is not zero). -->
      @if (listed()) {
        <ds-kpi-row kpis fit label="NYTD files at a glance" [tiles]="figures()" />
      }
      @if (listed() && toSend().length) {
        <ds-work-queue
          heading="Files to send"
          headingId="nytd-due-h"
          idPrefix="nytd-due-"
          [rows]="toSend()"
          [view]="queueView()"
          [groups]="groups()"
          [paged]="false"
        />
      }
      @if (canGenerate()) {
        <section class="ds-card ds-banded" aria-labelledby="nytd-gen-h">
          <header><h2 id="nytd-gen-h">Generate a file</h2></header>
          <div class="ds-card-body">
            <p>
              The file holds youth who received an independent living service in the period, youth surveyed at
              17 (baseline) and youth surveyed at 19 or 21 (follow-up). Generating replaces any earlier file
              for the period that has not been sent.
            </p>
            <form class="month" (ngSubmit)="generate()">
              <div class="ds-field">
                <label for="nytd-period">Report period</label>
                <select id="nytd-period" name="period" [(ngModel)]="period">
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
      <section class="ds-card ds-banded list" aria-labelledby="nytd-runs-h">
        <header><h2 id="nytd-runs-h">Files</h2></header>
        <div class="ds-card-body">
          <ds-kpi-grid
            caption="NYTD files"
            [tiles]="tiles"
            [compactTiles]="true"
            [columns]="columns"
            [rows]="runs()"
            [state]="listed() ? 'ready' : problem() ? 'error' : 'loading'"
            [status]="statusLabel"
            [exportable]="true"
            emptyMessage="No NYTD file has been generated yet."
          />
        </div>
      </section>
      <div rail class="ds-rail-stack">
        @if (listed()) {
          <ds-donut-card
            heading="Files by status"
            label="NYTD files by status"
            unit="Files"
            [slices]="slices()"
          />
          <ds-priority-alerts [alerts]="alerts()" />
          <ds-recent-activity heading="Recent files" [items]="recent()" empty="No NYTD file yet." />
        }
        <ccwis-useful-links />
      </div>
    </ds-dashboard-grid>
  `,
  styles: '.list { overflow: visible; }',
  styleUrl: '../finance/finance.css',
})
export class NytdPageComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  protected readonly runs = signal<NytdRunRow[]>([]);
  /** Increment 199: the list loaded, so its figures are real (not zeros after a failure). */
  protected readonly listed = signal(false);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  protected readonly tiles = FILE_TILES;
  protected readonly canGenerate = computed(() => this.session.can('reporting.nytd.use', 'use'));
  protected readonly periods = recentPeriods(agencyToday());
  protected period = this.periods[0]!.start;
  /** Increment 196: the KPI strip over the files (increment 260: the kit's KPI row). */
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
        key: 'below',
        label: 'Below the standards',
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
  /** Increment 260: the queue, the rail's donut, alerts and recent files, from the list. */
  protected readonly toSend = computed(() => filesToSend(this.runs()));
  protected readonly groups = computed(() => dueGroups(Date.now()));
  protected readonly queueView = computed(() => fileQueueView(BASE, nytdStatus, Date.now()));
  protected readonly slices = computed(() => statusSlices(this.runs(), (r) => r.status, nytdStatus));
  protected readonly alerts = computed(() =>
    fileListAlerts(this.runs(), BASE, Date.now(), { title: 'Below the standards' }),
  );
  protected readonly recent = computed(() => fileRecent(this.runs(), BASE, nytdStatus));
  protected readonly statusLabel = (r: { status: string }) => nytdStatus(r.status).label;
  protected readonly columns: GridColumn<NytdRunRow>[] = [
    {
      key: 'period',
      label: 'Report period',
      value: (r) => `${shortDate(r.periodStart)} to ${shortDate(r.periodEnd)}`,
      sortValue: (r) => r.periodStart,
      link: (r) => `${BASE}/${r.id}`,
    },
    {
      key: 'status',
      label: 'Status',
      value: (r) => nytdStatus(r.status).label,
      pill: (r) => nytdStatus(r.status).tone,
    },
    {
      key: 'youth',
      label: 'Youth',
      value: (r) =>
        `${r.recordCount} (served ${r.populationCounts.served ?? 0}, baseline ${r.populationCounts.baseline ?? 0}, follow-up ${r.populationCounts.followup ?? 0})`,
      sortValue: (r) => r.recordCount,
    },
    {
      key: 'compliance',
      label: 'Compliance',
      value: (r) => (r.meetsStandard ? 'Meets the standards' : 'Does not meet the standards yet'),
    },
    { key: 'due', label: 'Due', value: (r) => shortDate(r.dueOn), sortValue: (r) => r.dueOn },
  ];

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  /** Increment 260: the header's primary action moves to the period choice of "Generate a file". */
  protected startGenerate(): void {
    const el = document.getElementById('nytd-period');
    el?.scrollIntoView({ block: 'center' });
    el?.focus();
  }

  private async load(): Promise<void> {
    try {
      this.runs.set(await this.api.reportingGet<NytdRunRow[]>('nytd/runs'));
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
      const r = (await this.api.reportingPost('nytd/runs', { periodStart: this.period })) as NytdRunRow;
      await this.load();
      this.notice.set(`File generated with ${r.recordCount} youth.`);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
