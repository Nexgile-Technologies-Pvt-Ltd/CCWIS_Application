import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import {
  AlertsWidgetComponent,
  DonutCardComponent,
  type DonutSlice,
  RecentActivityComponent,
  type RecentItem,
  shortDateTime,
  type WidgetAlert,
} from '@ccwis/design/angular';
import type { ReportRow } from '../../core/api/ccwis-api';
import { byStatus, pastDue } from '../../shared/list-figures';
import { statusOf } from '../../shared/labels';
import { UsefulLinksComponent } from '../../shared/useful-links.component';

/**
 * Increment 224 (intake redesign, docs/design/intake-mockups-2026-11-05.md screen 2): the intake
 * list's right rail, "Intake at a glance", over the reports the list shows: the Intake queue donut
 * by status, Priority alerts (hidden when none), Recent activity and the agency's Useful links
 * (hidden when none). Figures show only once the list has loaded (a failure is not zero).
 * Increment 251: built from the look kit (ds-donut-card, ds-recent-activity, ds-useful-links).
 */
@Component({
  selector: 'ccwis-intake-list-glance',
  imports: [AlertsWidgetComponent, DonutCardComponent, RecentActivityComponent, UsefulLinksComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ds-rail-stack">
      @if (ready()) {
        <ds-donut-card
          heading="Intake queue"
          label="Reports by status"
          unit="Total reports"
          [slices]="byStatus()"
        />
        @if (alerts().length) {
          <ds-alerts-widget heading="Priority alerts" [alerts]="alerts()" />
        }
        <ds-recent-activity [items]="recent()" empty="No reports in this list." />
      }
      <ccwis-useful-links />
    </div>
  `,
})
export class IntakeListGlanceComponent {
  /** The reports the list shows. */
  readonly rows = input.required<readonly ReportRow[]>();
  /** False while the list loads or after it failed. */
  readonly ready = input(false);

  /** Increment 224: the Intake queue donut, the reports shown by status (with the status tone). */
  protected readonly byStatus = computed<DonutSlice[]>(() =>
    byStatus(this.rows(), (r) => r.status).map((s) => ({
      key: s.key,
      label: statusOf(s.key).label,
      count: s.count,
      tone: statusOf(s.key).tone,
    })),
  );
  /** Increment 224: Priority alerts over the reports shown; none shows no card. */
  protected readonly alerts = computed<WidgetAlert[]>(() => {
    const rows = this.rows();
    const now = Date.now();
    const immediate = rows.filter((r) => r.recommendedResponseHours === 0).length;
    const late = pastDue(
      rows.filter((r) => r.status === 'pending-approval'),
      (r) => r.decisionDueAt,
      now,
    );
    return [
      ...(immediate
        ? [
            {
              key: 'immediate',
              tone: 'error' as const,
              title: 'Immediate response criteria',
              detail: `${immediate} ${immediate === 1 ? 'report has' : 'reports have'} an immediate response.`,
            },
          ]
        : []),
      ...(late
        ? [
            {
              key: 'late',
              tone: 'error' as const,
              title: 'Screening decision past due',
              detail: `${late} ${late === 1 ? 'report is' : 'reports are'} past the decision time.`,
            },
          ]
        : []),
    ];
  });
  /** Increment 224: Recent activity, the three reports of this list updated last. */
  protected readonly recent = computed<RecentItem[]>(() =>
    [...this.rows()]
      .sort((a, b) => (b.updatedAt ?? b.receivedAt).localeCompare(a.updatedAt ?? a.receivedAt))
      .slice(0, 3)
      .map((r) => ({
        key: r.id,
        title: r.reportNumber,
        link: ['/app/intake/reports', r.id],
        detail: `${statusOf(r.status).label} · ${shortDateTime(r.updatedAt ?? r.receivedAt)}`,
      })),
  );
}
