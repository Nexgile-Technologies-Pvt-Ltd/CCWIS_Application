import { ChangeDetectionStrategy, Component, computed, inject, type OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  AlertComponent,
  DashboardGridComponent,
  DataGridComponent,
  DonutCardComponent,
  type GridState,
  IconComponent,
  KpiRowComponent,
  SectionCardComponent,
} from '@ccwis/design/angular';
import { CcwisApi, type TeamWorkload, type WorkerLoad } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { SessionService } from '../../core/session/session.service';
import { CodeLabels } from '../../shared/labels';
import { UsefulLinksComponent } from '../../shared/useful-links.component';
import { PageTabsComponent, type PageTab } from './page-tabs.component';
import { TeamMembersCardComponent } from './team-members-card.component';
import { WorkPageHeaderComponent } from './work-page-header.component';
import { assignmentColumns, overviewTiles, teamColumns, workloadTiles } from './workload-columns';
import { teamSlices, WORKLOAD_CODE_TABLES } from './workload-labels';

type TeamTab = 'overview' | 'assignments' | 'workload';
/** Mockups 2026-11-06: Performance has no data source yet, so it is not drawn. */
const TABS: readonly PageTab[] = [
  { key: 'overview', label: 'Team Overview', icon: 'groups' },
  { key: 'assignments', label: 'Assignments', icon: 'folder_open' },
  { key: 'workload', label: 'Workload', icon: 'assessment' },
];

/**
 * Increment 165 (supervisor workload view; model2 `sup-workload`, CJAMS supervisor menu WORKLOAD):
 * per member of the chosen team, the open intake reports, CPS cases by response, service cases and
 * children in out-of-home care, overdue and due-soon items, pending approvals, and the weighted score
 * against the caseload standard, in words. The worker opens their items (drill-down), where a case
 * is reassigned. The teams offered are those in the supervisor's area (server side).
 * Increment 257 (look kit rollout): the figures as KPI tiles, the members' grid with status pills,
 * and a rail with the team's open work by type (donut) and the Useful links.
 * Mockups 2026-11-06 ("My Team"): the team icon header and three tabs. Team Overview: four tiles,
 * Team Workload by Member and Assignment Actions (the existing assign inboxes and tabs);
 * Assignments: who carries which cases; Workload: the 165/257 figures and grid, unchanged.
 */
@Component({
  selector: 'ccwis-workload',
  imports: [
    WorkPageHeaderComponent,
    AlertComponent,
    DashboardGridComponent,
    DataGridComponent,
    DonutCardComponent,
    FormsModule,
    IconComponent,
    KpiRowComponent,
    PageTabsComponent,
    RouterLink,
    SectionCardComponent,
    TeamMembersCardComponent,
    UsefulLinksComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './workload.component.html',
  styleUrl: './workload.component.css',
})
export class WorkloadComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly codes = inject(CodeLabels);
  private readonly session = inject(SessionService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly tabs = TABS;
  protected readonly tab = signal<TeamTab>('overview');
  protected readonly view = signal<TeamWorkload | null>(null);
  protected readonly state = signal<GridState>('loading');
  protected readonly busy = signal(false);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly unitId = computed(() => this.view()?.unitId ?? '');
  protected readonly summary = computed(() => {
    const w = this.view()?.workers ?? [];
    const over = w.filter((r) => r.status === 'over').length;
    const overdue = w.reduce((n, r) => n + r.overdue, 0);
    const people = `${w.length} ${w.length === 1 ? 'person' : 'people'}`;
    return `${people}, ${over} over standard, ${overdue} overdue ${overdue === 1 ? 'item' : 'items'}.`;
  });
  protected readonly statusOf = (w: WorkerLoad) => w.statusLabel;
  /** Increment 257: the donut, the team's open items by type (the grid's counts summed). */
  protected readonly slices = computed(() => teamSlices(this.view()?.workers ?? []));
  protected readonly overview = computed(() => {
    const v = this.view();
    return v ? overviewTiles(v) : [];
  });
  /** Increment 197: the team's figures over the members shown. */
  protected readonly glance = computed(() => workloadTiles(this.view()?.workers ?? []));
  protected readonly columns = teamColumns(this.codes);
  protected readonly assignColumns = assignmentColumns(this.codes);
  /** The supervisor's assign inboxes on the Workspace (increments 145 and 246, `?inbox=`). */
  protected readonly canAssign = computed(() => this.session.can('casework.case.assign', 'use'));
  protected readonly canAssignCps = computed(
    () => this.canAssign() && this.session.can('investigation.case.read', 'read'),
  );

  ngOnInit(): void {
    void this.codes.load(...WORKLOAD_CODE_TABLES).catch(() => undefined);
    void this.load(this.route.snapshot.queryParamMap.get('unit') ?? undefined);
  }

  protected show(key: string): void {
    this.tab.set(key as TeamTab);
  }

  /** An action that opens another tab moves focus to that tab, as choosing it would. */
  protected open(key: TeamTab): void {
    this.tab.set(key);
    setTimeout(() => document.getElementById(`tm-tab-${key}`)?.focus());
  }

  protected chooseTeam(unitId: string): void {
    void this.router.navigate([], { queryParams: { unit: unitId || null }, replaceUrl: true });
    void this.load(unitId || undefined);
  }

  private async load(unitId?: string): Promise<void> {
    this.busy.set(true);
    this.state.set('loading');
    this.problem.set(null);
    try {
      this.view.set(await this.api.workload(unitId));
      this.state.set('ready');
    } catch (err) {
      this.problem.set(toProblem(err));
      this.state.set('error');
    } finally {
      this.busy.set(false);
    }
  }
}
