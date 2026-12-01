import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type OnInit,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  AlertComponent,
  DataGridComponent,
  type GridState,
  IconComponent,
  LoaderComponent,
  RecentActivityComponent,
  type RecentItem,
} from '@ccwis/design/angular';
import {
  type ApprovalRow,
  type CaseRow,
  type QueueItem,
  CcwisApi,
  type QueueView,
  type ReportRow,
  type ServiceCaseRow,
} from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { SessionService } from '../../core/session/session.service';
import { CodeLabels, statusOf } from '../../shared/labels';
import {
  DRILL_COLUMNS,
  type DrillRow,
  fromApprovals,
  fromCases,
  fromQueue,
  fromReports,
  fromServiceCases,
  KPI_TITLES,
  type KpiKey,
  type RoleKpiKey,
} from './kpi-drill';
import { HomePanelsComponent } from './home-panels.component';
import { WorkerDashboardComponent } from './worker-dashboard.component';
import { SupervisorDashboardComponent } from './supervisor-dashboard.component';
import { TeamGlanceComponent } from './team-glance.component';
import { CaseloadGlanceComponent } from './caseload-glance.component';
import { SubsidyNoticesPanelComponent } from './subsidy-notices-panel.component';
import { ApprovalsGlanceComponent } from '../../shared/approvals-glance.component';
import { approvalFigures } from '../../shared/approval-figures';
import { IntakeWorkspaceComponent } from './intake-workspace.component';
import { RoleWorkspaceComponent } from './role-workspace.component';
import { homeRole, ROLE_ACTIONS } from './role-profile';
import { loadRoleExtras, NO_EXTRAS, type RoleExtras } from './role-extras';
import { type RoleData, roleTiles } from './role-tiles';
import { roleAlerts, roleRecent } from './role-rail';
import { roleDrillRows } from './role-drill';

const SIMPLE_KEYS = new Set<string>([
  'overdue',
  'today',
  'approvals',
  'submitted',
  'screening',
  'cases',
  'intakes',
]);

/**
 * Workspace (prototype redesign "Case worker workspace" and "Supervisor team view"). Increment 224:
 * the intake worker's Workspace. Increment 252 (look rollout): every other role's Workspace is the
 * kit's (role-workspace.component), with the role's tiles, grids, queue and rail; this component
 * reads the data, chooses the role (role-profile.ts) and shows the records behind a tile.
 */
@Component({
  selector: 'ccwis-home',
  imports: [
    RouterLink,
    HomePanelsComponent,
    WorkerDashboardComponent,
    SupervisorDashboardComponent,
    IconComponent,
    AlertComponent,
    DataGridComponent,
    LoaderComponent,
    RecentActivityComponent,
    ApprovalsGlanceComponent,
    TeamGlanceComponent,
    CaseloadGlanceComponent,
    SubsidyNoticesPanelComponent,
    IntakeWorkspaceComponent,
    RoleWorkspaceComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './home.component.html',
  styleUrl: './home.component.css',
})
export class HomeComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly session = inject(SessionService);
  private readonly codes = inject(CodeLabels);
  /** Increment 246: `?inbox=service` opens that tab of the supervisor's assign inbox. */
  readonly inbox = input<string | undefined>(undefined);
  protected readonly queue = signal<QueueView | null>(null);
  protected readonly cases = signal<CaseRow[]>([]);
  /** Increment 127: open service cases, counted in the caseload with the CPS cases. */
  protected readonly serviceCases = signal<ServiceCaseRow[]>([]);
  /** Increment 157 (CJAMS dashboard Open / Closed): every case of the worker, closed ones too. */
  protected readonly allCases = signal<CaseRow[]>([]);
  protected readonly allServiceCases = signal<ServiceCaseRow[]>([]);
  protected readonly reports = signal<ReportRow[]>([]);
  protected readonly pendingReports = signal<ReportRow[]>([]);
  protected readonly problem = signal<ApiProblem | null>(null);
  /** Increment 81: the tile whose records show below, in the shared grid. */
  protected readonly kpi = signal<KpiKey | null>(null);
  protected readonly drillRows = signal<DrillRow[]>([]);
  protected readonly drillState = signal<GridState>('ready');
  protected readonly drillColumns = DRILL_COLUMNS;
  protected readonly kpiTitle = (k: KpiKey) => KPI_TITLES[k];

  private readonly can = (key: string, level: 'read' | 'use' | 'full') => this.session.can(key, level);
  /** Increment 252: which Workspace this user gets (from permissions; intake is chosen first). */
  protected readonly role = computed(() => homeRole(this.can));
  protected readonly decides = computed(() => this.session.can('workflow.approval.decide', 'use'));
  protected readonly isSupervisor = computed(() => this.role() === 'supervisor');
  protected readonly isIntake = computed(() => this.session.can('intake.report.use', 'use'));
  protected readonly isCaseworker = computed(() => this.session.can('investigation.case.use', 'use'));
  /** Increment 197: a service worker (service cases, no CPS cases) gets the caseload view too. */
  protected readonly isServiceWorker = computed(
    () => !this.isCaseworker() && this.session.can('casework.case.use', 'use'),
  );
  /** Increment 252: the caseworker's grids and caseload figures, for the caseworker and service roles. */
  protected readonly isWorker = computed(() => this.role() === 'caseworker' || this.role() === 'service');
  /**
   * Increment 224 (intake redesign): the intake worker (records reports; not a supervisor or a
   * caseworker) gets the intake Workspace. Other roles keep their dashboards.
   */
  protected readonly intakeHome = computed(
    () =>
      this.isIntake() &&
      !this.session.can('workflow.approval.decide', 'use') &&
      !this.isCaseworker() &&
      !this.isServiceWorker(),
  );
  /**
   * Increment 157's intake summary and assign inbox (increment 246), for approvers who read
   * intakes or assign cases. Increment 252: not drawn for approvers with neither (it had no rows).
   */
  protected readonly supervisorGrids = computed(
    () =>
      this.decides() &&
      (this.session.can('intake.report.read', 'read') || this.session.can('casework.case.assign', 'use')),
  );
  /** The greeting's role action (role-profile.ts), only with the permission its page checks. */
  protected readonly roleAction = computed(() => {
    const a = ROLE_ACTIONS[this.role()];
    return a && this.session.can(a.permission[0], a.permission[1]) ? a : null;
  });

  /** Increment 224: the Workspace's refresh button reloads the queue and the user's reports. */
  protected async refresh(): Promise<void> {
    try {
      const [queue, reports] = await Promise.all([
        this.api.queue(),
        this.isIntake() ? this.api.reports('mine') : Promise.resolve(this.reports()),
      ]);
      this.queue.set(queue);
      this.reports.set(reports);
      this.problem.set(null);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }
  /** Increment 197: the decisions waiting, for the supervisor's rail (the approval queue's rows). */
  private readonly approvals = signal<ApprovalRow[]>([]);
  /**
   * Increment 199: the approvals list loaded (null: not yet, or it failed). The "Awaiting your
   * approval" tile and the decisions rail count the same scoped rows the approval queue shows.
   */
  protected readonly approvalsLoaded = signal<boolean | null>(null);
  /** Increment 199: screening needs the intake reports too (a supervisor of another area has none). */
  protected readonly canScreen = computed(
    () => this.decides() && this.session.can('intake.report.read', 'read'),
  );
  /** Increment 199: the service cases could not be loaded; their figures are not shown as zero. */
  protected readonly serviceFailed = signal(false);
  protected readonly approvalFigures = computed(() => approvalFigures(this.approvals(), Date.now()));
  /** Increment 252: the role's own lists (IV-E, finance, QA, ICPC, appeals, workload). */
  protected readonly extras = signal<RoleExtras>(NO_EXTRAS);

  protected readonly roleData = computed<RoleData | null>(() => {
    const queue = this.queue();
    if (!queue) return null;
    return {
      role: this.role(),
      decides: this.decides(),
      queue,
      approvals: this.approvalsLoaded() ? this.approvals() : null,
      canScreen: this.canScreen(),
      pendingReports: this.pendingReports(),
      cases: this.cases(),
      serviceCases: this.serviceCases(),
      serviceFailed: this.serviceFailed(),
      iveSupervisor: this.session.can('eligibility.ive.assign', 'use'),
      fiscalSupervisor: this.session.can('finance.payment.approve', 'use'),
      extras: this.extras(),
    };
  });
  private readonly now = Date.now();
  protected readonly tiles = computed(() => (this.roleData() ? roleTiles(this.roleData()!) : []));
  protected readonly alerts = computed(() => (this.roleData() ? roleAlerts(this.roleData()!, this.now) : []));
  protected readonly recent = computed(() => (this.roleData() ? roleRecent(this.roleData()!) : null));
  /** The supervisor's "My intakes" rail card (increment 192), as the kit's recent activity. */
  protected readonly intakeItems = computed<RecentItem[]>(() =>
    this.reports()
      .slice(0, 6)
      .map((r) => ({
        key: r.id,
        title: r.reportNumber,
        link: ['/app/intake/reports', r.id],
        detail: statusOf(r.status).label,
      })),
  );

  /**
   * Mockups 2026-11-06: a work queue row's second line, "CPS-26-00004 · Child Protective
   * Services", for a case in the worker's own lists (the queue item links to it). Null otherwise.
   */
  protected readonly describe = (i: QueueItem): string | null => {
    const m = /^\/app\/(investigation|casework)\/cases\/([^/?#]+)/.exec(i.link);
    if (!m) return null;
    if (m[1] === 'investigation') {
      const c = this.allCases().find((x) => x.id === m[2]);
      if (!c) return null;
      // The code's label once loaded; the case's own label until then (never the raw code).
      const label = c.purpose ? this.codes.label('intake-purpose', c.purpose) : '';
      const type = label && label !== c.purpose ? label : c.caseLabel;
      return [c.caseNumber, type].filter(Boolean).join(' · ');
    }
    const s = this.allServiceCases().find((x) => x.id === m[2]);
    return s ? `${s.caseNumber} · Service case` : null;
  };

  async ngOnInit(): Promise<void> {
    void this.codes.load('intake-purpose').catch(() => undefined);
    try {
      const [queue, cases, reports, pending, service] = await Promise.all([
        this.api.queue(),
        this.session.can('investigation.case.read', 'read') ? this.api.cases('mine') : Promise.resolve([]),
        this.isIntake() ? this.api.reports('mine') : Promise.resolve([]),
        this.canScreen() ? this.api.reports('pending') : Promise.resolve([]),
        this.session.can('casework.case.read', 'read')
          ? this.api.serviceCases('mine').catch((): ServiceCaseRow[] => {
              this.serviceFailed.set(true);
              return [];
            })
          : Promise.resolve([]),
      ]);
      this.serviceCases.set(service.filter((c) => !['closed', 'cancelled'].includes(c.status)));
      this.allServiceCases.set(service);
      this.allCases.set(cases.filter((c) => c.status !== 'expunged'));
      this.queue.set(queue);
      this.cases.set(cases.filter((c) => !['expunged', 'cancelled'].includes(c.status)));
      this.reports.set(reports);
      this.pendingReports.set(pending);
      if (this.decides())
        void this.api.approvals().then(
          (a) => {
            this.approvals.set(a);
            this.approvalsLoaded.set(true);
          },
          () => this.approvalsLoaded.set(false),
        );
      if (!this.intakeHome())
        void loadRoleExtras(this.api, this.can, this.role()).then((x) => this.extras.set(x));
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  /** Choosing a tile shows its records below; choosing it again hides them. */
  protected async pick(picked: string): Promise<void> {
    const key = picked as KpiKey;
    if (this.kpi() === key) {
      this.kpi.set(null);
      return;
    }
    this.kpi.set(key);
    const q = this.queue();
    this.drillState.set('loading');
    try {
      const data = this.roleData();
      const rows: DrillRow[] = !SIMPLE_KEYS.has(key)
        ? data
          ? roleDrillRows(key as RoleKpiKey, data)
          : []
        : key === 'overdue'
          ? fromQueue(q?.groups.overdue ?? [], 'Overdue')
          : key === 'today'
            ? fromQueue(q?.groups.today ?? [], 'Due today')
            : key === 'approvals'
              ? fromApprovals((await this.api.approvals()).filter((a) => !a.ownSubmission))
              : key === 'submitted'
                ? fromApprovals((await this.api.approvals()).filter((a) => a.ownSubmission))
                : key === 'screening'
                  ? fromReports(this.pendingReports())
                  : key === 'cases'
                    ? [...fromCases(this.cases()), ...fromServiceCases(this.serviceCases())]
                    : fromReports(this.reports());
      this.drillRows.set(rows);
      this.drillState.set('ready');
    } catch (err) {
      this.problem.set(toProblem(err));
      this.drillState.set('error');
    }
  }
}
