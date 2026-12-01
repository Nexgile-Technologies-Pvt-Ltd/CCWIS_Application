import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import {
  AlertsWidgetComponent,
  DonutCardComponent,
  type DonutSlice,
  RecentActivityComponent,
  type RecentItem,
  shortDate,
  type WidgetAlert,
  WeekGlanceComponent,
} from '@ccwis/design/angular';
import type { ServiceCaseRow } from '../../core/api/ccwis-api';
import { agencyToday } from '../../core/session/session.service';
import { byStatus, pastDue } from '../../shared/list-figures';
import { statusOf } from '../../shared/labels';
import { UsefulLinksComponent } from '../../shared/useful-links.component';
import { weekStart } from '../home/workspace-figures';
import { weekCounts } from './casework-glance';

const isOpen = (r: ServiceCaseRow) => !['closed', 'cancelled'].includes(r.status);

/**
 * Increment 254 (look kit rollout): the service case list's right rail, "Cases at a glance", over
 * the cases the list shows: the next steps due this week, the cases by status, priority alerts
 * (hidden when none), the cases opened last (no link: the grid links each case number) and the
 * agency's useful links (hidden when none).
 * Figures show only once the list has loaded (a failure is not zero).
 */
@Component({
  selector: 'ccwis-service-case-list-glance',
  imports: [
    AlertsWidgetComponent,
    DonutCardComponent,
    RecentActivityComponent,
    UsefulLinksComponent,
    WeekGlanceComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ds-rail-stack">
      @if (ready()) {
        <ds-week-glance
          heading="Next steps this week"
          unit="due"
          [days]="week()"
          [(offset)]="offset"
          note="The next step of each case shown, by the day it is due."
        />
        <ds-donut-card heading="Case status" label="Cases by status" unit="Total cases" [slices]="slices()" />
        @if (alerts().length) {
          <ds-alerts-widget heading="Priority alerts" [alerts]="alerts()" />
        }
        <ds-recent-activity heading="Opened last" [items]="recent()" empty="No cases in this list." />
      }
      <ccwis-useful-links />
    </div>
  `,
})
export class ServiceCaseListGlanceComponent {
  /** The cases the list shows. */
  readonly rows = input.required<readonly ServiceCaseRow[]>();
  /** False while the list loads or after it failed. */
  readonly ready = input(false);

  private readonly today = agencyToday();
  protected readonly offset = signal(0);
  protected readonly week = computed(() =>
    weekCounts(
      this.rows()
        .filter(isOpen)
        .flatMap((r) => (r.nextDue ? [r.nextDue.dueAt] : [])),
      weekStart(this.today, this.offset()),
      this.today,
      (iso) => agencyToday(Date.parse(iso)),
    ),
  );
  protected readonly slices = computed<DonutSlice[]>(() =>
    byStatus(this.rows(), (r) => r.status).map((s) => ({
      key: s.key,
      label: statusOf(s.key).label,
      count: s.count,
      tone: statusOf(s.key).tone,
    })),
  );
  protected readonly alerts = computed<WidgetAlert[]>(() => {
    const rows = this.rows();
    const open = rows.filter(isOpen);
    const late = pastDue(open, (r) => r.nextDue?.dueAt, Date.now());
    const waiting = rows.filter((r) => r.status === 'to-be-assigned').length;
    return [
      ...(late
        ? [
            {
              key: 'late',
              tone: 'error' as const,
              title: 'Overdue next steps',
              detail: `${late} ${late === 1 ? 'case has' : 'cases have'} an overdue next step.`,
            },
          ]
        : []),
      ...(waiting
        ? [
            {
              key: 'waiting',
              tone: 'warning' as const,
              title: 'Waiting for a family worker',
              detail: `${waiting} ${waiting === 1 ? 'case is' : 'cases are'} to be assigned.`,
            },
          ]
        : []),
    ];
  });
  protected readonly recent = computed<RecentItem[]>(() =>
    [...this.rows()]
      .sort((a, b) => b.openedAt.localeCompare(a.openedAt))
      .slice(0, 3)
      .map((r) => ({
        key: r.id,
        title: r.caseNumber,
        detail: `${statusOf(r.status).label} · opened ${shortDate(r.openedAt)}`,
      })),
  );
}
