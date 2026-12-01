import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { DonutCardComponent, PriorityAlertsComponent, RecentActivityComponent } from '@ccwis/design/angular';
import type { ApprovalRow } from '../../core/api/queue-types';
import { approvalFigures } from '../../shared/approval-figures';
import { ApprovalsGlanceComponent } from '../../shared/approvals-glance.component';
import { UsefulLinksComponent } from '../../shared/useful-links.component';
import { approvalKind, type InboxTab } from './approval-columns';
import { kindSlices, overdueAlerts, recentDecisions } from './approval-queue';

/**
 * Increment 257 (look kit rollout): the approval inbox's rail, "Queue at a glance": the donut of
 * pending decisions by kind, Priority alerts (overdue decisions per queue group, hidden when none),
 * the 197 figures ("Waiting decisions", with the 202 24-hour figure), Recent decisions (the
 * last three of "All approval records") and the agency's Useful links (hidden when none). Figures
 * show only once their source has loaded; a failed history hides Recent decisions.
 */
@Component({
  selector: 'ccwis-approvals-rail',
  imports: [
    ApprovalsGlanceComponent,
    DonutCardComponent,
    PriorityAlertsComponent,
    RecentActivityComponent,
    UsefulLinksComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ds-rail-stack">
      @if (ready()) {
        @if (rows().length) {
          <ds-donut-card
            heading="Approvals by kind"
            label="Pending decisions by kind"
            unit="Pending decisions"
            [slices]="slices()"
          />
        }
        <ds-priority-alerts [alerts]="alerts()" (chosen)="chosen.emit($any($event))" />
        <ccwis-approvals-glance heading="Waiting decisions" [figures]="figures()" />
      }
      @if (historyReady()) {
        <ds-recent-activity
          heading="Recent decisions"
          [items]="recent()"
          empty="No decisions in the last 90 days."
        />
      }
      <ccwis-useful-links />
    </div>
  `,
})
export class ApprovalsRailComponent {
  /** Every pending decision (all tabs, any assignee). */
  readonly rows = input.required<readonly ApprovalRow[]>();
  /** The decisions of the last 90 days. */
  readonly history = input.required<readonly ApprovalRow[]>();
  /** False while the queue loads or after it failed. */
  readonly ready = input(false);
  readonly historyReady = input(false);
  /** An alert was chosen: the tab of its queue group. */
  readonly chosen = output<InboxTab>();

  protected readonly slices = computed(() => kindSlices(this.rows()));
  protected readonly alerts = computed(() => overdueAlerts(this.rows(), Date.now()));
  /** Increment 197: the rail's figures over every pending decision. */
  protected readonly figures = computed(() =>
    approvalFigures(this.rows(), Date.now(), (a) => a.event || approvalKind(a)),
  );
  protected readonly recent = computed(() => recentDecisions(this.history()));
}
