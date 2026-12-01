import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  type OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  AlertComponent,
  DashboardGridComponent,
  type GridColumn,
  type GridState,
  IconComponent,
  KpiGridComponent,
  PageHeaderComponent,
  shortDateTime,
  KpiRowComponent,
  type KpiRowTile,
} from '@ccwis/design/angular';
import { dueWithin, pastDue } from '../../shared/list-figures';
import { CcwisApi, type ReportRow } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { SessionService } from '../../core/session/session.service';
import { statusOf, CodeLabels } from '../../shared/labels';
import { NarrativeDialogComponent } from './narrative-dialog.component';
import { IntakeListGlanceComponent } from './intake-list-glance.component';
import { INTAKE_TILES, timeLeft } from './intake-list-model';

type Scope = 'mine' | 'pending' | 'recent';

/** Intake list: my reports, reports waiting for screening (supervisors), recent reports. */
@Component({
  selector: 'ccwis-intake-list',
  imports: [
    PageHeaderComponent,
    KpiGridComponent,
    KpiRowComponent,
    DashboardGridComponent,
    IntakeListGlanceComponent,
    AlertComponent,
    RouterLink,
    IconComponent,
    NarrativeDialogComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-page-header
      title="Intake"
      subtitle="Reports of suspected maltreatment, from receipt to screening decision."
      [crumbs]="[{ label: 'Workspace', link: '/app/home' }, { label: 'Intake' }]"
      art="family"
    >
      @if (session.can('intake.report.use', 'use')) {
        <a class="ds-btn primary" routerLink="/app/intake/new"
          ><ds-icon name="add" [size]="18" /> New report</a
        >
      }
    </ds-page-header>
    <div class="tabs" role="tablist" aria-label="Which reports">
      @for (t of tabs(); track t.key) {
        <button type="button" role="tab" [attr.aria-selected]="scope() === t.key" (click)="choose(t.key)">
          {{ t.label }}
        </button>
      }
    </div>
    @if (problem(); as p) {
      <ds-alert type="error" heading="Reports could not be loaded" [reference]="p.reference">{{
        p.message
      }}</ds-alert>
    }
    <!-- Increment 224 (intake redesign, screen 2): large figures, status tiles and the grid in the
         centre; the list at a glance on the right (donut by status, alerts, recent activity, links). -->
    <ds-dashboard-grid railLabel="Intake at a glance">
      <!-- Increment 199: figures only once the list has loaded (a failure is not zero). -->
      @if (state() === 'ready') {
        <ds-kpi-row kpis fit label="This list at a glance" [tiles]="glance()" />
      }
      <section class="ds-card list" aria-labelledby="report-list-h">
        <header>
          <h2 id="report-list-h">Report list</h2>
          @if (state() === 'ready') {
            <span class="count">{{ shown().length }}</span>
          }
        </header>
        <div class="ds-card-body">
          <ds-kpi-grid
            caption="Reports"
            [tiles]="tiles"
            [compactTiles]="true"
            [columns]="columns"
            [rows]="shown()"
            [state]="state()"
            [status]="statusLabel"
            [exportable]="session.can('intake.report.read', 'read')"
            emptyMessage="No reports here. Use New report to record one."
          >
            @if (scope() === 'pending') {
              <!-- Increment 157 (CJAMS Intake Referrals supervisor filter, video 1 f0066): defaults to you.
                   Unified pass (U-GRID): it sits in the grid toolbar beside the search. -->
              <div class="sup" toolbar>
                <label for="sup-filter">Supervisor</label>
                <select
                  id="sup-filter"
                  [value]="supervisor()"
                  (change)="supervisor.set($any($event.target).value)"
                >
                  @for (o of supervisorOptions(); track o.id) {
                    <option [value]="o.id" [selected]="supervisor() === o.id">{{ o.name }}</option>
                  }
                </select>
              </div>
            }
          </ds-kpi-grid>
        </div>
      </section>
      <ccwis-intake-list-glance rail [rows]="shown()" [ready]="state() === 'ready'" />
    </ds-dashboard-grid>
    <ccwis-narrative-dialog #narrative />
  `,
  styles: `
    /* Phase 2: list tabs: a calm underline bar, clear hover and focus, one scrollable row on phones. */
    .tabs {
      display: flex;
      gap: var(--space-1);
      border-bottom: 1px solid var(--line);
      margin-bottom: var(--space-4);
      overflow-x: auto;
      scrollbar-width: thin;
    }
    .tabs button {
      font: inherit;
      font-weight: 600;
      background: none;
      border: 0;
      border-bottom: 3px solid transparent;
      border-radius: var(--control-radius) var(--control-radius) 0 0;
      min-height: 2.75rem;
      padding: var(--space-2) var(--space-4);
      margin-bottom: -1px;
      white-space: nowrap;
      cursor: pointer;
      color: var(--muted);
    }
    .tabs button:hover {
      background: var(--hover);
      color: var(--text);
    }
    .tabs button:focus-visible {
      outline: 2px solid var(--focus);
      outline-offset: -2px;
    }
    .tabs button[aria-selected='true'] {
      border-bottom-color: var(--primary);
      color: var(--text);
      font-weight: 700;
    }
    /* Unified pass (U-GRID): the supervisor filter sits in the grid toolbar, its label beside it. */
    .sup {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
      max-width: 100%;
    }
    .sup label {
      font-weight: 700;
      margin: 0;
    }
    .sup select {
      font: inherit;
      min-width: 14rem;
      max-width: 100%;
      min-height: var(--control-h);
      padding: 0 var(--space-3);
      border: 1px solid var(--control-border);
      border-radius: var(--control-radius);
      background-color: var(--surface);
      color: var(--text);
    }
    /* The grid's Columns panel may open past the card. */
    .list {
      overflow: visible;
    }
    .list > header {
      gap: var(--space-2);
      justify-content: flex-start;
    }
    .count {
      font-size: var(--text-xs);
      font-weight: 700;
      border-radius: var(--radius-pill);
      padding: 0.05rem 0.5rem;
      background: var(--surface-sunken);
    }
  `,
})
export class IntakeListComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly codes = inject(CodeLabels);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly session = inject(SessionService);
  protected readonly scope = signal<Scope>('mine');
  protected readonly rows = signal<ReportRow[]>([]);
  /**
   * Increment 157 (CJAMS Intake Referrals supervisor filter): whose queue the Waiting for screening
   * tab shows; the signed-in supervisor by default, or all. A report sent to no one in particular
   * (anyone who may decide) shows in every supervisor's queue.
   */
  protected readonly supervisor = signal<string>('me');
  protected readonly supervisorOptions = computed(() => {
    const me = this.session.session()?.userId ?? '';
    const others = new Map<string, string>();
    for (const r of this.rows())
      if (r.sentToId && r.sentToId !== me) others.set(r.sentToId, r.sentTo ?? r.sentToId);
    return [
      { id: 'me', name: 'Me (' + (this.session.session()?.displayName ?? '') + ')' },
      ...[...others].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
      { id: 'all', name: 'All supervisors' },
    ];
  });
  protected readonly shown = computed(() => {
    if (this.scope() !== 'pending' || this.supervisor() === 'all') return this.rows();
    const who = this.supervisor() === 'me' ? (this.session.session()?.userId ?? '') : this.supervisor();
    return this.rows().filter((r) => !r.sentToId || r.sentToId === who);
  });
  protected readonly state = signal<GridState>('loading');
  /** Increment 197: figures over the reports shown (screening clock, response, prior reports). */
  protected readonly glance = computed<KpiRowTile[]>(() => {
    const rows = this.shown();
    const now = Date.now();
    const waiting = rows.filter((r) => r.status === 'pending-approval');
    const late = pastDue(waiting, (r) => r.decisionDueAt, now);
    const immediate = rows.filter((r) => r.recommendedResponseHours === 0).length;
    return [
      {
        key: 'late',
        label: 'Decision past due',
        value: late,
        tone: late ? 'error' : 'success',
        icon: late ? 'error' : 'check_circle',
      },
      {
        key: 'soon',
        label: 'Decision due within a day',
        value: dueWithin(waiting, (r) => r.decisionDueAt, now, 1),
        tone: 'warning',
        icon: 'schedule',
      },
      {
        key: 'now',
        label: 'Immediate response',
        value: immediate,
        tone: immediate ? 'warning' : 'neutral',
        icon: 'priority_high',
      },
      {
        key: 'prior',
        label: 'Have prior reports',
        value: rows.filter((r) => (r.priorReports ?? 0) > 0).length,
        tone: 'neutral',
        icon: 'history',
      },
    ];
  });
  private readonly narrative = viewChild.required(NarrativeDialogComponent);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly tabs = computed(() => [
    ...(this.session.can('intake.report.use', 'use') ? [{ key: 'mine' as Scope, label: 'My reports' }] : []),
    ...(this.session.can('intake.report.decide', 'use')
      ? [{ key: 'pending' as Scope, label: 'Waiting for screening' }]
      : []),
    { key: 'recent' as Scope, label: 'All recent' },
  ]);
  /** Increment 82: KPI tiles over the list; choosing one shows its reports below. */
  protected readonly tiles = INTAKE_TILES;
  protected readonly statusLabel = (r: ReportRow) => statusOf(r.status).label;

  protected readonly columns: GridColumn<ReportRow>[] = [
    {
      key: 'n',
      label: 'Report',
      value: (r) => r.reportNumber,
      sortable: true,
      link: (r) => `/app/intake/reports/${r.id}`,
    },
    {
      key: 'p',
      label: 'Purpose',
      value: (r) => (r.purpose ? this.codes.label('intake-purpose', r.purpose) : '—'),
      sortable: true,
    },
    {
      // Increment 148 (CJAMS My Intakes "NARRATIVE": the document icon opens the narrative).
      key: 'nar',
      label: 'Narrative',
      value: () => 'View',
      sortable: false,
      filterable: false,
      action: {
        label: () => 'View',
        ariaLabel: (r) => `View the narrative of ${r.reportNumber}`,
        run: (r) => void this.narrative().open(r),
      },
    },
    { key: 'h', label: 'Head of household', value: (r) => r.headOfHousehold ?? '—', sortable: true },
    {
      key: 's',
      label: 'Status',
      value: (r) => statusOf(r.status).label,
      sortable: true,
      // Increment 224: the status as a pill in its tone (the words carry the meaning).
      pill: (r) => statusOf(r.status).tone,
    },
    {
      // CJAMS supervisor queue "Time left": the screening decision clock; "Non CPS" when the purpose has none.
      key: 'tl',
      label: 'Time left',
      value: (r) => timeLeft(r),
      sortValue: (r) => r.decisionDueAt ?? '9999',
    },
    {
      key: 'pr',
      label: 'Prior reports',
      value: (r) => (r.priorReports ? String(r.priorReports) : '—'),
      sortValue: (r) => String(r.priorReports ?? 0).padStart(4, '0'),
    },
    {
      key: 'r',
      label: 'Received',
      value: (r) => shortDateTime(r.receivedAt),
      sortValue: (r) => r.receivedAt,
    },
    {
      key: 'sub',
      label: 'Submitted',
      value: (r) => (r.submittedAt ? shortDateTime(r.submittedAt) : '—'),
      sortValue: (r) => r.submittedAt ?? '',
    },
    {
      key: 'u',
      label: 'Updated',
      value: (r) => (r.updatedAt ? shortDateTime(r.updatedAt) : '—'),
      sortValue: (r) => r.updatedAt ?? '',
    },
    { key: 'w', label: 'Intake worker', value: (r) => r.screener },
    {
      key: 't',
      label: 'Recommended response',
      value: (r) =>
        r.recommendedResponseHours === null
          ? '—'
          : r.recommendedResponseHours === 0
            ? 'Immediate'
            : `${r.recommendedResponseHours} hours`,
      pill: (r) =>
        r.recommendedResponseHours === null ? null : r.recommendedResponseHours === 0 ? 'error' : 'info',
    },
  ];

  ngOnInit(): void {
    void this.codes.load('intake-purpose');
    // Increment 224: the left navigation's Intake sub-items open a tab by its `scope` (My reports,
    // Waiting for screening); a scope the user has no tab for falls back to the first tab.
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const asked = params.get('scope');
      const tab = this.tabs().find((t) => t.key === asked)?.key ?? this.tabs()[0]?.key ?? 'recent';
      if (tab !== this.scope() || this.state() !== 'ready') void this.load(tab);
    });
  }

  /** Increment 224: choosing a tab puts its scope in the address, so the navigation marks it. */
  protected choose(scope: Scope): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { scope }, replaceUrl: true });
  }

  protected async load(scope: Scope): Promise<void> {
    this.scope.set(scope);
    this.state.set('loading');
    try {
      this.rows.set(await this.api.reports(scope));
      this.state.set('ready');
    } catch (err) {
      this.problem.set(toProblem(err));
      this.state.set('error');
    }
  }
}
