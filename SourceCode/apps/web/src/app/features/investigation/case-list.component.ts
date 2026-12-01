import { ChangeDetectionStrategy, Component, computed, inject, type OnInit, signal } from '@angular/core';
import {
  AlertComponent,
  DashboardGridComponent,
  DataGridComponent,
  type GridColumn,
  type GridState,
  IconComponent,
  KpiGridComponent,
  KpiRowComponent,
  type KpiRowTile,
  PageHeaderComponent,
  SectionCardComponent,
  shortDate,
} from '@ccwis/design/angular';
import { type CaseRow, CcwisApi, type RetentionRow } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { SessionService } from '../../core/session/session.service';
import { Router, RouterLink } from '@angular/router';
import { CodeLabels, statusOf } from '../../shared/labels';
import { CASE_COLUMNS, CASE_TILES } from './case-list-model';
import { caseFigures } from './case-list-figures';
import { CaseListGlanceComponent } from './case-list-glance.component';

type Scope = 'mine' | 'team' | 'appealable' | 'appeals' | 'retention';

/** CPS cases (investigations and family assessments): my cases, the team's (oversight), appealable completed cases, my appeals. */
@Component({
  selector: 'ccwis-case-list',
  imports: [
    PageHeaderComponent,
    DashboardGridComponent,
    DataGridComponent,
    KpiGridComponent,
    KpiRowComponent,
    SectionCardComponent,
    AlertComponent,
    IconComponent,
    RouterLink,
    CaseListGlanceComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-page-header
      title="CPS cases"
      subtitle="Investigations and family assessments."
      [crumbs]="[{ label: 'Workspace', link: '/app/home' }, { label: 'CPS cases' }]"
      art="family"
    >
      <!-- Increment 253 (look kit): cases open from a screening decision, so the primary action is
           the existing case search (the Quick actions' "Search case", same permission). -->
      @if (session.can('search.global.read', 'read')) {
        <a class="ds-btn primary" routerLink="/app/search" [queryParams]="{ type: 'case' }"
          ><ds-icon name="search" [size]="18" /> Search cases</a
        >
      }
    </ds-page-header>
    <div class="tabs" role="tablist" aria-label="Which cases">
      @for (t of tabs(); track t.key) {
        <button type="button" role="tab" [attr.aria-selected]="scope() === t.key" (click)="load(t.key)">
          {{ t.label }}
        </button>
      }
    </div>
    <div aria-live="polite">
      @if (notice()) {
        <ds-alert type="success">{{ notice() }}</ds-alert>
      }
    </div>
    @if (problem(); as p) {
      <ds-alert type="error" heading="Cases could not be loaded" [reference]="p.reference">{{
        p.message
      }}</ds-alert>
    }
    @if (scope() === 'retention') {
      <p class="ds-muted">
        Closed records past their retention date. A later report about the same people holds a record; a due
        record is expunged from its case page. Nothing is removed automatically.
      </p>
      <ds-section-card
        banded
        heading="Records past retention"
        [count]="state() === 'ready' ? retentionRows().length : null"
      >
        <ds-data-grid
          caption="Retention review"
          [columns]="retentionColumns"
          [rows]="retentionRows()"
          [state]="state()"
          emptyMessage="No records are past their retention date."
        />
      </ds-section-card>
    } @else {
      <!-- Increment 191 follow-up: on every case list the holder can open, My appeals included. -->
      @if (canSeeExpunged && (scope() === 'mine' || scope() === 'team' || scope() === 'appeals')) {
        <label class="expunged">
          <input type="checkbox" name="expunged" [checked]="expunged()" (change)="toggleExpunged()" />
          Show expunged cases
        </label>
      }
      <!-- Increment 253 (look kit, "List page"): large figures, status tiles and the grid in the
           centre; the list at a glance on the right (donut by status, alerts, recent activity, links). -->
      <ds-dashboard-grid railLabel="CPS cases at a glance">
        <!-- Increment 199: figures only once the list has loaded (a failure is not zero). -->
        @if (state() === 'ready') {
          <ds-kpi-row kpis fit label="This list at a glance" [tiles]="glance()" />
        }
        <section class="ds-card list" aria-labelledby="case-list-h">
          <header>
            <h2 id="case-list-h">Case list</h2>
            @if (state() === 'ready') {
              <span class="count">{{ rows().length }}</span>
            }
          </header>
          <div class="ds-card-body">
            <ds-kpi-grid
              caption="Cases"
              [tiles]="tiles"
              [compactTiles]="true"
              [columns]="columns"
              [rows]="rows()"
              [state]="state()"
              [status]="statusLabel"
              [exportable]="true"
              emptyMessage="No cases here."
            />
          </div>
        </section>
        <ccwis-case-list-glance rail [rows]="rows()" [ready]="state() === 'ready'" />
      </ds-dashboard-grid>
    }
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
    .expunged {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      min-height: 2rem;
      margin-bottom: var(--space-3);
      font-weight: 600;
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
export class CaseListComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly session = inject(SessionService);
  private readonly codes = inject(CodeLabels);
  private readonly router = inject(Router);
  protected readonly notice = signal('');
  protected readonly scope = signal<Scope>('mine');
  protected readonly rows = signal<CaseRow[]>([]);
  protected readonly retentionRows = signal<RetentionRow[]>([]);
  protected readonly state = signal<GridState>('loading');
  protected readonly problem = signal<ApiProblem | null>(null);
  /**
   * Increment 191 (APX-23; S3-EXP r11, r13 "Show Expunged Cases" in case search): only for holders
   * of investigation.expunged.read; the server checks the permission again.
   */
  protected readonly canSeeExpunged = this.session.can('investigation.expunged.read', 'read');
  protected readonly expunged = signal(false);
  protected readonly tabs = computed(() => [
    ...(this.session.can('investigation.case.use', 'use') ||
    this.session.can('investigation.case.approve', 'use')
      ? [{ key: 'mine' as Scope, label: 'My cases' }]
      : []),
    ...(this.session.can('investigation.case.approve', 'use')
      ? [{ key: 'team' as Scope, label: 'Team' }]
      : []),
    ...(this.session.can('investigation.case.assign', 'use')
      ? [{ key: 'appealable' as Scope, label: 'Completed, appealable' }]
      : []),
    ...(this.session.can('appeal.case.use', 'use')
      ? [
          { key: 'appeals' as Scope, label: 'My appeals' },
          { key: 'retention' as Scope, label: 'Retention review' },
        ]
      : []),
  ]);
  /** Increment 82: KPI tiles over the cases; choosing one shows its cases below. */
  protected readonly tiles = CASE_TILES;
  /** Increment 197: figures over the cases shown (increment 253: the kit's large tinted tiles). */
  protected readonly glance = computed<KpiRowTile[]>(() => caseFigures(this.rows(), Date.now()));
  protected readonly statusLabel = (r: CaseRow) => statusOf(r.status).label;
  protected readonly columns: GridColumn<CaseRow>[] = CASE_COLUMNS;

  protected readonly retentionColumns: GridColumn<RetentionRow>[] = [
    {
      key: 'c',
      label: 'Case',
      value: (r) => r.caseNumber,
      sortable: true,
      link: (r) => `/app/investigation/cases/${r.id}`,
    },
    {
      key: 'd',
      label: 'Finding',
      value: (r) => (r.disposition ? this.codes.label('finding', r.disposition) : '—'),
      sortable: true,
    },
    // Increment 191 (APX-21): the date that made the record due, not the case's latest date.
    {
      key: 'e',
      label: 'Retention ended',
      value: (r) => shortDate(r.dueOn ?? r.eligibleOn),
      sortable: true,
    },
    {
      key: 'x',
      label: 'Expunges',
      value: (r) =>
        r.partial
          ? `${r.dueAllegationIds?.length ?? 0} allegation(s); the rest are kept to ${shortDate(r.eligibleOn)}`
          : 'Whole record',
    },
    {
      key: 's',
      label: 'Review',
      value: (r) =>
        r.legalHold
          ? 'Held by a legal hold'
          : r.state === 'held'
            ? `Held by later report ${r.heldBy?.reportNumber ?? ''}`
            : 'Due for expungement',
      sortable: true,
    },
  ];

  ngOnInit(): void {
    void this.codes.load('finding');
    // Increment 191 (F3): back from a whole-record expungement, with its message, on the review tab.
    const back = this.router.getCurrentNavigation()?.extras.state ?? history.state;
    const notice = typeof back?.['notice'] === 'string' ? (back['notice'] as string) : '';
    this.notice.set(notice);
    const tabs = this.tabs().map((t) => t.key);
    const asked = back?.['scope'] as Scope | undefined;
    void this.load(asked && tabs.includes(asked) ? asked : (tabs[0] ?? 'mine'));
  }

  protected toggleExpunged(): void {
    this.expunged.update((v) => !v);
    void this.load(this.scope());
  }

  protected async load(scope: Scope): Promise<void> {
    this.scope.set(scope);
    this.state.set('loading');
    try {
      if (scope === 'retention') this.retentionRows.set(await this.api.expungementReview());
      else this.rows.set(await this.api.cases(scope, this.canSeeExpunged && this.expunged()));
      this.state.set('ready');
    } catch (err) {
      this.problem.set(toProblem(err));
      this.state.set('error');
    }
  }
}
