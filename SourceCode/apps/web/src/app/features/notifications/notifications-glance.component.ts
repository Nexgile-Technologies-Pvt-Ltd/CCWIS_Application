import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { DonutCardComponent, PriorityAlertsComponent } from '@ccwis/design/angular';
import type { NotificationItem } from '../../core/api/notifications-api';
import { UsefulLinksComponent } from '../../shared/useful-links.component';
import { byPriority, unreadUrgent } from './notification-figures';

/**
 * Increment 256 (look kit rollout, docs/design/look-kit.md): the inbox's right rail, "Inbox at a
 * glance", over the notifications on the page shown: Priority alerts (urgent or high not yet read;
 * hidden when none, and while only unread are shown, where choosing it would change nothing), the
 * notifications by priority as a donut, and the agency's Useful links (hidden when none). Figures
 * show only once the inbox has loaded (a failure is not zero).
 */
@Component({
  selector: 'ccwis-notifications-glance',
  imports: [DonutCardComponent, PriorityAlertsComponent, UsefulLinksComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ds-rail-stack">
      @if (ready()) {
        @if (!unreadOnly()) {
          <ds-priority-alerts [alerts]="alerts()" (chosen)="showUnread.emit()" />
        }
        @if (slices().length) {
          <ds-donut-card
            heading="By priority"
            label="Notifications on this page by priority"
            unit="On this page"
            [slices]="slices()"
          />
        }
      }
      <ccwis-useful-links />
    </div>
  `,
})
export class NotificationsGlanceComponent {
  /** The notifications on the page shown. */
  readonly items = input.required<readonly NotificationItem[]>();
  /** False while the inbox loads or after it failed. */
  readonly ready = input(false);
  /** True while the inbox shows only unread notifications. */
  readonly unreadOnly = input(false);
  /** The priority alert was chosen: show the unread notifications. */
  readonly showUnread = output<void>();

  protected readonly alerts = computed(() => unreadUrgent(this.items()));
  protected readonly slices = computed(() => byPriority(this.items()));
}
