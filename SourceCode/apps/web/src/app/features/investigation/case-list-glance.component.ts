import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import {
  AlertsWidgetComponent,
  DonutCardComponent,
  type DonutSlice,
  RecentActivityComponent,
  type RecentItem,
  shortDate,
  type WidgetAlert,
} from '@ccwis/design/angular';
import type { CaseRow } from '../../core/api/ccwis-api';
import { byStatus, pastDue, plural } from '../../shared/list-figures';
import { statusOf } from '../../shared/labels';
import { UsefulLinksComponent } from '../../shared/useful-links.component';
import { latestEvent } from './case-list-figures';

/**
 * Increment 253 (look kit rollout, docs/design/look-kit.md "List page"): the CPS case list's right
 * rail, "CPS cases at a glance", over the cases the list shows: a donut by status, Priority alerts
 * (hidden when none), Recent activity and the agency's Useful links (hidden when none). Figures
 * show only once the list has loaded (a failure is not zero).
 */
@Component({
  selector: 'ccwis-case-list-glance',
  imports: [AlertsWidgetComponent, DonutCardComponent, RecentActivityComponent, UsefulLinksComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ds-rail-stack">
      @if (ready()) {
        <ds-donut-card
          heading="Caseload by status"
          label="Cases by status"
          unit="Total cases"
          [slices]="byStatus()"
        />
        @if (alerts().length) {
          <ds-alerts-widget heading="Priority alerts" [alerts]="alerts()" />
        }
        <ds-recent-activity [items]="recent()" empty="No cases in this list." />
      }
      <ccwis-useful-links />
    </div>
  `,
})
export class CaseListGlanceComponent {
  /** The cases the list shows. */
  readonly rows = input.required<readonly CaseRow[]>();
  /** False while the list loads or after it failed. */
  readonly ready = input(false);

  /** The cases shown by status, in the status tone. */
  protected readonly byStatus = computed<DonutSlice[]>(() =>
    byStatus(this.rows(), (r) => r.status).map((s) => ({
      key: s.key,
      label: statusOf(s.key).label,
      count: s.count,
      tone: statusOf(s.key).tone,
    })),
  );

  /** Next steps past due and cases not yet accepted, over the cases shown; none shows no card. */
  protected readonly alerts = computed<WidgetAlert[]>(() => {
    const rows = this.rows();
    const late = pastDue(rows, (r) => r.nextDue?.dueAt, Date.now());
    const waiting = rows.filter((r) => r.status === 'assigned').length;
    return [
      ...(late
        ? [
            {
              key: 'late',
              tone: 'error' as const,
              title: 'Next step overdue',
              detail: `${plural(late, 'case')} past the next step's due time.`,
            },
          ]
        : []),
      ...(waiting
        ? [
            {
              key: 'accept',
              tone: 'warning' as const,
              title: 'Not yet accepted',
              detail: `${plural(waiting, 'case')} assigned and not accepted.`,
            },
          ]
        : []),
    ];
  });

  /** The three cases of this list with the latest dated event (completed, accepted, started). */
  protected readonly recent = computed<RecentItem[]>(() =>
    this.rows()
      .map((r) => ({ r, e: latestEvent(r) }))
      .sort((a, b) => b.e.at.localeCompare(a.e.at))
      .slice(0, 3)
      .map(({ r, e }) => ({
        key: r.id,
        title: r.caseNumber,
        link: ['/app/investigation/cases', r.id],
        detail: `${r.caseLabel} · ${e.what} ${shortDate(e.at)}`,
      })),
  );
}
