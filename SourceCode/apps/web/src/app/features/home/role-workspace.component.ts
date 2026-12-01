import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import {
  DashboardGridComponent,
  DonutCardComponent,
  type DonutSlice,
  GreetingHeaderComponent,
  KpiRowComponent,
  type KpiRowTile,
  type PriorityAlert,
  PriorityAlertsComponent,
  type QueueRowView,
  type QueueTab,
  RecentActivityComponent,
  WeekGlanceComponent,
  WorkQueueComponent,
} from '@ccwis/design/angular';
import type { QueueItem, QueueView } from '../../core/api/ccwis-api';
import { agencyToday } from '../../core/session/session.service';
import { UiSettings } from '../../core/ui-settings.service';
import { UsefulLinksComponent } from '../../shared/useful-links.component';
import type { KpiKey } from './kpi-drill';
import {
  NEXT_UP_GROUPS,
  type NextUpChip,
  nextUpItems,
  nextUpView,
  sortWork,
  WORK_KINDS,
  WORK_SORTS,
  type WorkKind,
  workQueueChips,
} from './next-up';
import type { RecentCard } from './role-rail';
import { weekAtGlance, weekStart, workload } from './workspace-figures';

/**
 * Increment 252 (look rollout, home dashboards): the Workspace of every role but intake (which has
 * its own, increment 224), composed from the look kit like the intake Workspace:
 *
 * - the greeting header with the role's actions (`[actions]`);
 * - the role's tinted KPI tiles, each drilling into its records (`[drill]`);
 * - the role's grids (default slot, above the work card; `[below]`, under it: the supervisor's
 *   intake summary and assign inbox);
 * - the rail: the week at a glance and workload donut (from `/work/queue`), priority alerts, the
 *   role's figures (`[glance]`), the role's recent items and the agency's useful links.
 *
 * Mockups 2026-11-06 (approved caseworker Workspace): the main column is ONE tabbed card. "My Work
 * Queue (n)" is the former "Next up" (chips, sort, a kind filter, groups Overdue / Coming up, a
 * priority and a due pill per row); "My Cases" (when the page gives `[cases]`, the worker's case
 * lists) and "Recently Completed" (the queue's done work) are its other tabs. A role without the
 * My Cases tab (the supervisor's mockup) gets one card "My Next Up (n)" with the same chips instead.
 *
 * The page gives the tiles, alerts and recent items (role-tiles.ts, role-rail.ts); this component
 * only lays them out and turns the queue into the kit's rows, days and slices.
 */
@Component({
  selector: 'ccwis-role-workspace',
  imports: [
    DashboardGridComponent,
    DonutCardComponent,
    GreetingHeaderComponent,
    KpiRowComponent,
    PriorityAlertsComponent,
    RecentActivityComponent,
    UsefulLinksComponent,
    WeekGlanceComponent,
    WorkQueueComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './role-workspace.component.html',
  styles: `
    .kind {
      display: inline-flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
      font-size: var(--text-sm);
      font-weight: 600;
    }
    .kind select {
      font: inherit;
      font-weight: 400;
      min-height: 2.25rem;
      padding: 0 var(--space-2);
      color: var(--text);
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
    }
  `,
})
export class RoleWorkspaceComponent {
  private readonly ui = inject(UiSettings);
  readonly queue = input.required<QueueView>();
  readonly displayName = input<string>('');
  readonly tiles = input<readonly KpiRowTile[]>([]);
  readonly alerts = input<readonly PriorityAlert[]>([]);
  readonly recent = input<RecentCard | null>(null);
  /** The KPI tile whose records show below (the home page's drill-down). */
  readonly kpi = input<KpiKey | null>(null);
  /** Mockups 2026-11-06: a "My Cases" tab holding the page's `[cases]` content (the worker's lists). */
  readonly casesTab = input(false);
  /** Mockups 2026-11-06: a queue row's case number and type, from the lists the page loaded. */
  readonly describe = input<((i: QueueItem) => string | null) | null>(null);
  /** Mockups 2026-11-06: the header's title instead of the greeting (the supervisor's Workspace). */
  readonly title = input<string>('');
  readonly picked = output<string>();

  protected readonly now = signal(Date.now());

  // ---- the work card: My Work Queue, My Cases, Recently Completed ----
  protected readonly tab = signal<string>('queue');
  protected readonly openCount = computed(() => nextUpItems(this.queue(), 'all').length);
  protected readonly tabs = computed<QueueTab[]>(() => [
    { key: 'queue', label: `My Work Queue (${this.openCount()})`, icon: 'list' },
    ...(this.casesTab() ? [{ key: 'cases', label: 'My Cases', icon: 'folder_open' }] : []),
    { key: 'done', label: 'Recently Completed', icon: 'history' },
  ]);
  protected readonly onQueue = computed(() => this.tab() === 'queue');
  protected readonly chip = signal<string>('all');
  protected readonly chips = computed(() => workQueueChips(this.queue()));
  protected readonly sorts = WORK_SORTS;
  protected readonly sort = signal<string>('due');
  protected readonly kinds = WORK_KINDS;
  protected readonly kind = signal<WorkKind>('all');
  /** The rows of the chosen tab and chip, before the kind filter (the "of" in "Tasks shown"). */
  private readonly unfiltered = computed(() =>
    this.tab() === 'done'
      ? nextUpItems(this.queue(), 'done')
      : this.tab() === 'queue'
        ? nextUpItems(this.queue(), this.chip() as NextUpChip)
        : [],
  );
  protected readonly shownOf = computed(() => this.unfiltered().length);
  protected readonly rows = computed(() => {
    const kind = this.kind();
    const rows = this.onQueue()
      ? this.unfiltered().filter((i) => kind === 'all' || i.kind === kind)
      : this.unfiltered();
    return sortWork(rows, this.onQueue() ? this.sort() : 'due-late', this.now(), this.ui.taskPriority());
  });
  protected readonly groups = NEXT_UP_GROUPS;
  protected readonly view = (i: QueueItem): QueueRowView => {
    const v = nextUpView(i, this.now(), {
      priority: this.ui.taskPriority(),
      describe: this.describe() ?? undefined,
    });
    return i.group === 'done' ? { ...v, icon: 'check_circle' } : v;
  };
  protected pickKind(e: Event): void {
    this.kind.set((e.target as HTMLSelectElement).value as WorkKind);
  }

  // ---- the rail ----
  private readonly todayIso = agencyToday();
  protected readonly weekOffset = signal(0);
  protected readonly week = computed(() =>
    weekAtGlance(this.queue(), weekStart(this.todayIso, this.weekOffset()), this.todayIso, (iso) =>
      agencyToday(Date.parse(iso)),
    ),
  );
  protected readonly loadSlices = computed<DonutSlice[]>(() => {
    const l = workload(this.queue(), this.now());
    return [
      { key: 'overdue', label: 'Overdue', count: l.overdue, tone: 'error' },
      { key: 'soon', label: 'Due soon', count: l.dueSoon, tone: 'warning' },
      { key: 'track', label: 'On track', count: l.onTrack, tone: 'success' },
    ];
  });
}
