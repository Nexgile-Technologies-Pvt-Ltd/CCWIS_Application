import { ChangeDetectionStrategy, Component, computed, inject, type OnInit, signal } from '@angular/core';
import {
  AlertComponent,
  dueInfo,
  type GridColumn,
  type GridState,
  PageHeaderComponent,
  shortDate,
  DashboardGridComponent,
  KpiGridComponent,
  KpiRowComponent,
  type KpiRowTile,
  type KpiTile,
  SectionCardComponent,
} from '@ccwis/design/angular';
import { dueWithin, inLastDays } from '../../shared/list-figures';
import { CcwisApi, type ServiceCaseRow } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { SessionService } from '../../core/session/session.service';
import { statusOf } from '../../shared/labels';
import { ServiceCaseListGlanceComponent } from './service-case-list-glance.component';
import { ActivatedRoute } from '@angular/router';
import { isAdoptionRow } from '../home/adoption-case-columns';

type Scope = 'mine' | 'to-be-assigned' | 'team';

/**
 * Service cases (request for services): my cases, cases waiting for a family worker, the team's.
 * Increment 254 (look kit rollout, docs/design/look-kit.md "List page"): the page header with its
 * art, the list figures as a KPI row, the status tiles over the grid (status pills) and "Cases at a
 * glance" on the right.
 */
@Component({
  selector: 'ccwis-service-case-list',
  imports: [
    PageHeaderComponent,
    KpiGridComponent,
    KpiRowComponent,
    DashboardGridComponent,
    SectionCardComponent,
    AlertComponent,
    ServiceCaseListGlanceComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-page-header
      [title]="page().title"
      [subtitle]="page().subtitle"
      [crumbs]="[{ label: 'Workspace', link: '/app/home' }, { label: page().title }]"
      art="family"
    />
    <div class="tabs" role="tablist" aria-label="Which cases">
      @for (t of tabs(); track t.key) {
        <button type="button" role="tab" [attr.aria-selected]="scope() === t.key" (click)="load(t.key)">
          {{ t.label }}
        </button>
      }
    </div>
    @if (problem(); as p) {
      <ds-alert type="error" heading="Cases could not be loaded" [reference]="p.reference">{{
        p.message
      }}</ds-alert>
    }
    <!-- Increment 254 (look kit): the figures, the list in a section card, the rail on the right. -->
    <ds-dashboard-grid railLabel="Cases at a glance">
      <!-- Increment 199: figures only once the list has loaded (a failure is not zero). -->
      @if (state() === 'ready') {
        <ds-kpi-row kpis fit label="This list at a glance" [tiles]="glance()" />
      }
      <ds-section-card
        class="list"
        [heading]="page().list"
        [count]="state() === 'ready' ? rows().length : null"
      >
        <ds-kpi-grid
          [caption]="page().title"
          [tiles]="tiles"
          [compactTiles]="true"
          [status]="statusLabel"
          [exportable]="true"
          [columns]="columns"
          [rows]="rows()"
          [state]="state()"
          [emptyMessage]="scope() === 'to-be-assigned' ? 'Every case has a family worker.' : page().empty"
        />
      </ds-section-card>
      <ccwis-service-case-list-glance rail [rows]="rows()" [ready]="state() === 'ready'" />
    </ds-dashboard-grid>
  `,
  styles: `
    .tabs {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem;
      border-bottom: 1px solid var(--border);
      margin-bottom: 1rem;
    }
    .tabs button {
      font: inherit;
      background: none;
      border: 0;
      border-bottom: 0.25rem solid transparent;
      padding: 0.5rem 0.9rem;
      cursor: pointer;
      color: var(--text);
    }
    .tabs button[aria-selected='true'] {
      border-bottom-color: var(--primary);
      font-weight: 700;
    }
    /* The grid's Columns panel may open past the card. */
    .list {
      overflow: visible;
    }
  `,
})
export class ServiceCaseListComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  /** The Cases menu's "Adoption cases" opens this list with only the adoption cases. */
  private readonly adoption = inject(ActivatedRoute).snapshot.data['program'] === 'adoption';
  protected readonly page = computed(() =>
    this.adoption
      ? {
          title: 'Adoption cases',
          subtitle:
            'Children adopted from care: the adoption assistance agreement, annual reviews and payments.',
          list: 'Adoption case list',
          empty:
            'No adoption cases here. An adoption case opens when the adoption is finalised and the case is routed.',
        }
      : {
          title: 'Service cases',
          subtitle: 'In-home services for families who asked for help, without a CPS investigation.',
          list: 'Service case list',
          empty: 'No cases here.',
        },
  );
  protected readonly scope = signal<Scope>('mine');
  protected readonly rows = signal<ServiceCaseRow[]>([]);
  protected readonly state = signal<GridState>('loading');
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly tabs = computed(() => [
    { key: 'mine' as Scope, label: 'My cases' },
    ...(this.session.can('casework.case.assign', 'use')
      ? [
          { key: 'to-be-assigned' as Scope, label: 'To be assigned' },
          { key: 'team' as Scope, label: 'Team' },
        ]
      : []),
  ]);
  /** Increment 82: KPI tiles over the list; choosing one shows its records below. */
  protected readonly tiles: KpiTile<ServiceCaseRow>[] = [
    {
      key: 'overdue',
      label: 'Next step overdue',
      context: 'Act on these first',
      match: (r) => Boolean(r.nextDue && Date.parse(r.nextDue.dueAt) < Date.now()),
      tone: 'error',
      icon: 'error',
    },
    {
      key: 'unassigned',
      label: 'To be assigned',
      context: 'Need a family worker',
      match: (r) => r.status === 'to-be-assigned',
      tone: 'warning',
      icon: 'person',
    },
    {
      key: 'open',
      label: 'Open',
      context: 'Casework under way',
      match: (r) => r.status === 'open',
      tone: 'info',
      icon: 'folder_open',
    },
    {
      key: 'closing',
      label: 'Closure in review',
      context: 'Open until the supervisor approves',
      match: (r) => r.status === 'closure-requested',
      tone: 'info',
      icon: 'verified_user',
    },
    {
      key: 'icwa',
      label: 'ICWA',
      context: 'Reason to know a child is an Indian child',
      match: (r) => Boolean(r.icwa),
      tone: 'neutral',
      icon: 'groups',
    },
  ];
  /** Increment 197: figures over the cases shown (the next step, new cases, nothing scheduled). */
  protected readonly glance = computed<KpiRowTile[]>(() => {
    const rows = this.rows();
    const now = Date.now();
    const open = rows.filter((r) => !['closed', 'cancelled'].includes(r.status));
    const unscheduled = open.filter((r) => !r.nextDue).length;
    return [
      {
        key: 'soon',
        label: 'Next step within 7 days',
        value: dueWithin(rows, (r) => r.nextDue?.dueAt, now, 7),
        tone: 'warning',
        icon: 'schedule',
      },
      {
        key: 'new',
        label: 'Opened in the last 30 days',
        value: inLastDays(rows, (r) => r.openedAt, now, 30),
        tone: 'info',
        icon: 'event',
      },
      {
        key: 'none',
        label: 'Open, nothing scheduled',
        value: unscheduled,
        tone: 'neutral',
        icon: 'calendar_today',
      },
    ];
  });
  protected readonly statusLabel = (r: ServiceCaseRow) => statusOf(r.status).label;
  protected readonly columns: GridColumn<ServiceCaseRow>[] = [
    {
      key: 'c',
      label: 'Case',
      value: (r) => r.caseNumber,
      sortable: true,
      link: (r) => `/app/casework/cases/${r.id}`,
    },
    { key: 'f', label: 'Children', value: (r) => r.focus || '—', sortable: true },
    {
      key: 'i',
      label: 'ICWA',
      value: (r) => (r.icwa ? 'ICWA' : ''),
      sortable: true,
      pill: (r) => (r.icwa ? 'warning' : null),
    },
    {
      key: 's',
      label: 'Status',
      value: (r) => statusOf(r.status).label,
      sortable: true,
      pill: (r) => statusOf(r.status).tone,
    },
    { key: 'w', label: 'Family worker', value: (r) => r.worker || 'Not assigned', sortable: true },
    { key: 'o', label: 'Opened', value: (r) => shortDate(r.openedAt), sortable: true },
    {
      key: 'd',
      label: 'Next due',
      value: (r) =>
        r.nextDue ? `${r.nextDue.label.split(' · ')[0]}: ${dueInfo(r.nextDue.dueAt)?.label ?? ''}` : '—',
    },
  ];

  ngOnInit(): void {
    void this.load(this.session.can('casework.case.assign', 'use') ? 'to-be-assigned' : 'mine');
  }

  protected async load(scope: Scope): Promise<void> {
    this.scope.set(scope);
    this.state.set('loading');
    try {
      const rows = await this.api.serviceCases(scope);
      this.rows.set(this.adoption ? rows.filter(isAdoptionRow) : rows);
      this.state.set('ready');
    } catch (err) {
      this.problem.set(toProblem(err));
      this.state.set('error');
    }
  }
}
