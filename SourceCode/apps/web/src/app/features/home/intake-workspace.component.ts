import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type OnInit,
  output,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  DashboardGridComponent,
  DonutCardComponent,
  type DonutSlice,
  GreetingHeaderComponent,
  IconComponent,
  KpiRowComponent,
  type KpiRowTile,
  type PriorityAlert,
  PriorityAlertsComponent,
  type QueueGroup,
  type QueuePill,
  type QueueRowView,
  type QueueTab,
  RecentActivityComponent,
  type RecentItem,
  shortDate,
  shortDateTime,
  WeekGlanceComponent,
  WorkQueueComponent,
} from '@ccwis/design/angular';
import type { QueueItem, QueueView, ReportRow } from '../../core/api/ccwis-api';
import { agencyToday } from '../../core/session/session.service';
import { CodeLabels, statusOf } from '../../shared/labels';
import { UsefulLinksComponent } from '../../shared/useful-links.component';
import type { KpiKey } from './kpi-drill';
import {
  chipItems,
  dueLabel,
  type QueueChip,
  type QueueSort,
  reportOf,
  sortItems,
  weekAtGlance,
  weekStart,
  workload,
} from './workspace-figures';

/** A row of the work queue card: a queue item (joined to the user's report) or one of their reports. */
type Row =
  | {
      readonly kind: 'item';
      readonly item: QueueItem;
      readonly report: ReportRow | null;
      readonly due: string | null;
      readonly overdue: boolean;
    }
  | { readonly kind: 'report'; readonly report: ReportRow };

const TABS: readonly QueueTab[] = [
  { key: 'queue', label: 'My work queue', icon: 'list' },
  { key: 'reports', label: 'My reports', icon: 'phone' },
  { key: 'done', label: 'Recently completed', icon: 'check_circle' },
];
const SORTS = [
  { value: 'due-asc', label: 'Due date (earliest)' },
  { value: 'due-desc', label: 'Due date (latest)' },
  { value: 'title', label: 'Task name' },
];
const OPEN_GROUPS: readonly QueueGroup<Row>[] = [
  {
    key: 'overdue',
    label: 'Overdue',
    tone: 'danger',
    icon: 'warning',
    match: (r) => r.kind === 'item' && r.overdue,
  },
  {
    key: 'coming',
    label: 'Coming up',
    tone: 'info',
    icon: 'schedule',
    match: (r) => r.kind === 'item' && !r.overdue,
  },
];
const DONE_GROUPS: readonly QueueGroup<Row>[] = [
  { key: 'done', label: 'Recently completed', tone: 'success', icon: 'check_circle', match: () => true },
];
/** CPS-032: All shows the open work, then the recently completed work under its own heading. */
const ALL_GROUPS: readonly QueueGroup<Row>[] = [
  ...OPEN_GROUPS.map((g) => ({
    ...g,
    match: (r: Row) => !(r.kind === 'item' && r.item.group === 'done') && g.match(r),
  })),
  {
    key: 'done',
    label: 'Recently completed',
    tone: 'success',
    icon: 'check_circle',
    match: (r) => r.kind === 'item' && r.item.group === 'done',
  },
];

/**
 * Increment 224 (intake redesign, docs/design/intake-mockups-2026-11-05.md screen 1): the intake
 * worker's Workspace. The greeting, four KPI tiles (the same server counts and drill-downs as
 * before), the work queue with tabs, chips, sort, groups and pages, and the right rail (the week,
 * the workload donut, priority alerts, recent reports and the agency's useful links). Every figure
 * comes from `/work/queue` and `/intake/reports?scope=mine`, which the workspace already loads
 * (workspace-figures.ts, unit tested). The work items have no priority, so no priority pill shows.
 *
 * Increment 251: composed from the look kit (docs/design/look-kit.md); this component only turns
 * the intake data into the kit's tiles, rows, days, slices, alerts and items.
 */
@Component({
  selector: 'ccwis-intake-workspace',
  imports: [
    RouterLink,
    DashboardGridComponent,
    DonutCardComponent,
    GreetingHeaderComponent,
    IconComponent,
    KpiRowComponent,
    PriorityAlertsComponent,
    RecentActivityComponent,
    UsefulLinksComponent,
    WeekGlanceComponent,
    WorkQueueComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './intake-workspace.component.html',
  styleUrl: './intake-workspace.component.css',
})
export class IntakeWorkspaceComponent implements OnInit {
  private readonly codes = inject(CodeLabels);
  readonly queue = input.required<QueueView>();
  readonly reports = input<readonly ReportRow[]>([]);
  readonly displayName = input<string>('');
  /** The KPI tile whose records show below (the home page's drill-down). */
  readonly kpi = input<KpiKey | null>(null);
  readonly picked = output<KpiKey>();
  readonly refresh = output<void>();

  protected readonly tabs = TABS;
  protected readonly sorts = SORTS;
  protected readonly now = signal(Date.now());

  protected readonly tiles = computed<KpiRowTile[]>(() => {
    const c = this.queue().counts;
    return [
      {
        key: 'overdue',
        label: 'Overdue items',
        value: c.overdue,
        hint: 'Act on these first',
        tone: 'danger',
        icon: 'warning',
      },
      {
        key: 'today',
        label: 'Due today',
        value: c.today,
        hint: 'Before the end of today',
        tone: 'warning',
        icon: 'calendar_today',
      },
      {
        key: 'submitted',
        label: 'Waiting for your supervisor',
        value: c.mySubmissionsPending,
        hint: 'Submitted by you',
        tone: 'info',
        icon: 'hourglass_empty',
      },
      {
        key: 'intakes',
        label: 'My intakes',
        value: this.reports().length,
        hint: 'Reports you created',
        tone: 'success',
        icon: 'phone',
      },
    ];
  });

  // ---- the work queue card ----
  protected readonly tab = signal<string>('queue');
  protected readonly chip = signal<string>('all');
  protected readonly sort = signal<string>('due-asc');
  private readonly done = computed(() => this.tab() === 'done' || this.chip() === 'done');

  protected readonly chips = computed(() => {
    const q = this.queue();
    return (
      [
        { key: 'all', label: 'All' },
        { key: 'overdue', label: 'Overdue' },
        { key: 'soon', label: 'Due soon' },
        { key: 'done', label: 'Recently completed' },
      ] as const
    ).map((c) => ({ ...c, count: chipItems(q, c.key).length }));
  });
  protected readonly myReports = computed(() =>
    [...this.reports()].sort((a, b) =>
      (b.updatedAt ?? b.receivedAt).localeCompare(a.updatedAt ?? a.receivedAt),
    ),
  );
  protected readonly rows = computed<Row[]>(() => {
    if (this.tab() === 'reports') return this.myReports().map((report) => ({ kind: 'report', report }));
    const now = this.now();
    const chip = (this.tab() === 'done' ? 'done' : this.chip()) as QueueChip;
    return sortItems(chipItems(this.queue(), chip), this.sort() as QueueSort).map((item) => ({
      kind: 'item',
      item,
      report: reportOf(item, this.reports()),
      due: item.group === 'done' ? null : dueLabel(item.dueAt, now),
      overdue: item.group === 'overdue',
    }));
  });
  protected readonly groups = computed(() =>
    this.tab() === 'reports'
      ? []
      : this.done()
        ? DONE_GROUPS
        : this.tab() === 'queue' && this.chip() === 'all'
          ? ALL_GROUPS
          : OPEN_GROUPS,
  );
  /** How a row reads: the report id, the task, "purpose • Received date", status and due pills. */
  protected readonly view = (r: Row): QueueRowView => {
    const rep = r.report;
    const reportLink = rep ? ['/app/intake/reports', rep.id] : null;
    const id = rep && reportLink ? { label: rep.reportNumber, link: reportLink } : undefined;
    const detail = rep ? `${this.purpose(rep) || 'Report'} • Received ${shortDate(rep.receivedAt)}` : '';
    const status: QueuePill[] = rep
      ? [{ label: statusOf(rep.status).label, tone: statusOf(rep.status).tone }]
      : [];
    if (r.kind === 'report')
      return {
        key: r.report.id,
        icon: 'phone',
        id,
        detail,
        pills: status,
        open: { label: 'Open', link: reportLink ?? '/app/intake', name: r.report.reportNumber },
      };
    const { item } = r;
    const doneItem = item.group === 'done';
    const pills: QueuePill[] = [
      ...status,
      ...(!rep && item.kind === 'approval' ? [{ label: 'Awaiting you', tone: 'info' as const }] : []),
      ...(r.due
        ? [{ label: r.due, tone: r.overdue ? ('danger' as const) : ('warning' as const) }]
        : doneItem
          ? [{ label: 'Done', tone: 'success' as const }]
          : []),
    ];
    return {
      key: item.id,
      id,
      title: item.title,
      detail: rep ? detail : item.detail,
      pills,
      open: {
        label: item.kind === 'approval' ? 'Review' : doneItem ? 'View' : 'Open',
        link: item.link,
        name: item.title,
      },
    };
  };
  protected readonly empty = computed(() =>
    this.tab() === 'reports' ? 'No reports yet. Start with "New report".' : 'Nothing here right now.',
  );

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
  /** Priority alerts from the user's own reports and queue; hidden when there are none. */
  protected readonly alerts = computed<PriorityAlert[]>(() => {
    const mine = this.reports();
    const immediate = mine.filter(
      (r) => r.recommendedResponseHours === 0 && !['screened-out'].includes(r.status),
    ).length;
    const returned = mine.filter((r) => r.status === 'returned').length;
    const overdue = this.queue().counts.overdue;
    const out: PriorityAlert[] = [];
    if (immediate)
      out.push({
        key: 'immediate',
        title: 'Immediate response criteria',
        detail: `${immediate} of your reports ${immediate === 1 ? 'has' : 'have'} an immediate response.`,
        link: '/app/intake',
      });
    if (returned)
      out.push({
        key: 'returned',
        title: 'Returned for changes',
        detail: `${returned} ${returned === 1 ? 'report needs' : 'reports need'} your changes.`,
        link: '/app/intake',
      });
    if (overdue)
      out.push({
        key: 'overdue',
        title: 'Overdue work',
        detail: `${overdue} ${overdue === 1 ? 'item is' : 'items are'} past due.`,
        link: '/app/home',
        fragment: 'next-up',
      });
    return out;
  });
  protected readonly recent = computed<RecentItem[]>(() =>
    this.myReports()
      .slice(0, 3)
      .map((r) => ({
        key: r.id,
        title: r.reportNumber,
        link: ['/app/intake/reports', r.id],
        detail: `${statusOf(r.status).label} • Updated ${shortDateTime(r.updatedAt ?? r.receivedAt)}`,
      })),
  );

  ngOnInit(): void {
    void this.codes.load('intake-purpose');
  }

  protected purpose(r: ReportRow): string {
    return r.purpose ? this.codes.label('intake-purpose', r.purpose) : '';
  }
  protected pick(key: string): void {
    this.picked.emit(key as KpiKey);
  }
  protected reload(): void {
    this.now.set(Date.now());
    this.refresh.emit();
  }
}
