import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import {
  DonutCardComponent,
  type DonutSlice,
  type PriorityAlert,
  PriorityAlertsComponent,
  RecentActivityComponent,
  type RecentItem,
} from '@ccwis/design/angular';
import { UsefulLinksComponent } from '../../shared/useful-links.component';

/**
 * Increment 259 (look kit rollout, docs/design/look-kit.md "List page"): the right rail of a
 * finance or eligibility list, composed from the kit: the summary donut, Priority alerts (hidden
 * when none), Recent activity and the agency's Useful links (hidden when none). The page passes
 * only what it already loaded; nothing shows until the list has loaded (a failure is not zero).
 * A donut with no slices is not drawn.
 */
@Component({
  selector: 'ccwis-list-rail',
  imports: [DonutCardComponent, PriorityAlertsComponent, RecentActivityComponent, UsefulLinksComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ds-rail-stack">
      @if (ready()) {
        @if (slices().length) {
          <ds-donut-card
            [heading]="donutHeading()"
            [label]="donutLabel()"
            [unit]="unit()"
            [slices]="slices()"
          />
        }
        <ds-priority-alerts [alerts]="alerts()" (chosen)="chosen.emit($event)" />
        @if (showRecent()) {
          <ds-recent-activity [heading]="recentHeading()" [items]="recent()" [empty]="recentEmpty()" />
        }
      }
      <ng-content />
      <ccwis-useful-links />
    </div>
  `,
})
export class ListRailComponent {
  /** False while the list loads or after it failed. */
  readonly ready = input(false);
  readonly donutHeading = input('Summary');
  readonly donutLabel = input('');
  readonly unit = input('Total');
  readonly slices = input<readonly DonutSlice[]>([]);
  readonly alerts = input<readonly PriorityAlert[]>([]);
  readonly recent = input<readonly RecentItem[]>([]);
  readonly recentHeading = input('Recent activity');
  readonly recentEmpty = input('Nothing yet.');
  /** False on a list whose rows carry no date to order them by. */
  readonly showRecent = input(true);
  /** An alert without a link was chosen (the page moves to the card behind it). */
  readonly chosen = output<string>();
}
