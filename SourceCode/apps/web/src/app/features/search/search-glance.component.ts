import { ChangeDetectionStrategy, Component, inject, type OnInit, signal } from '@angular/core';
import { RecentActivityComponent, type RecentItem } from '@ccwis/design/angular';
import { NotificationsApi } from '../../core/api/notifications-api';
import { UsefulLinksComponent } from '../../shared/useful-links.component';
import { recentNotices } from './search-figures';

/**
 * Increment 256 (look kit rollout, docs/design/look-kit.md): the search page's right rail,
 * "Search at a glance". Recent activity is the user's own latest notifications (the inbox the bell
 * reads, `GET /notifications`, limited by the server to the user); it shows only once that list has
 * loaded (a failure draws no card, never an empty "nothing yet"). The items carry no link: opening
 * a notification marks it read, which the inbox does, so the card links to the inbox. Then the
 * agency's Useful links (hidden when none).
 */
@Component({
  selector: 'ccwis-search-glance',
  imports: [RecentActivityComponent, UsefulLinksComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ds-rail-stack">
      @if (recent(); as items) {
        <ds-recent-activity
          variant="timeline"
          allLabel="All notifications"
          allLink="/app/notifications"
          empty="No notifications yet."
          [items]="items"
        />
      }
      <ccwis-useful-links />
    </div>
  `,
})
export class SearchGlanceComponent implements OnInit {
  private readonly notifications = inject(NotificationsApi);
  /** Null until the inbox has loaded, and after it failed. */
  protected readonly recent = signal<RecentItem[] | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      const page = await this.notifications.list({ state: 'all', page: 1, pageSize: 5 });
      this.recent.set(recentNotices(page.items));
    } catch {
      this.recent.set(null);
    }
  }
}
