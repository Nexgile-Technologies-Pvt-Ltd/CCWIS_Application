import { ChangeDetectionStrategy, Component, computed, inject, type OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
  AlertComponent,
  DashboardGridComponent,
  IconComponent,
  KpiRowComponent,
  PageHeaderComponent,
  shortDate,
  shortDateTime,
  StatusChipComponent,
  type Tone,
} from '@ccwis/design/angular';
import { inboxGlance } from './notification-figures';
import { NotificationsGlanceComponent } from './notifications-glance.component';
import { type ApiProblem, toProblem } from '../../core/api/api';
import {
  type NotificationItem,
  type NotificationPage,
  NotificationsApi,
} from '../../core/api/notifications-api';

type Source = 'system' | 'external';
type State = 'all' | 'unread' | 'read';
const PAGE_SIZE = 25;
const PRIORITY: Record<string, string> = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' };
/** Increment 256: the priority pill's tone (the words carry the meaning). */
const PRIORITY_TONE: Record<string, Tone> = {
  low: 'neutral',
  normal: 'info',
  high: 'warning',
  urgent: 'error',
};

/**
 * Increment 162 (BR-NOTIF-001; CJAMS Notifications inbox, page `notifications`): System alerts and
 * Alerts from external entities, a read/unread filter, paging, select one or all, mark read or
 * unread, delete selected (the row is kept, hidden from the inbox), and opening a notification
 * marks it read and goes to its record.
 */
@Component({
  selector: 'ccwis-notifications',
  imports: [
    PageHeaderComponent,
    AlertComponent,
    FormsModule,
    RouterLink,
    KpiRowComponent,
    DashboardGridComponent,
    IconComponent,
    StatusChipComponent,
    NotificationsGlanceComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- Increment 256 (look kit): header drawing, and the preferences as the primary action. -->
    <ds-page-header
      title="Notifications"
      subtitle="Alerts about your cases and work. Opening one marks it read and takes you to the record."
      [crumbs]="[{ label: 'Workspace', link: '/app/home' }, { label: 'Notifications' }]"
      art="calendar"
    >
      <a class="ds-btn primary" routerLink="/app/notifications/preferences"
        ><ds-icon name="settings" [size]="18" /> Notification preferences</a
      >
    </ds-page-header>
    <div aria-live="polite">
      @if (notice()) {
        <ds-alert type="success">{{ notice() }}</ds-alert>
      }
    </div>
    @if (problem(); as p) {
      <ds-alert type="error" heading="That did not work" [reference]="p.reference">{{ p.message }}</ds-alert>
    }
    <!-- Increment 197: the inbox at a glance. -->
    <!-- Increment 199: figures only once the list has loaded (a failure is not zero). -->
    <!-- Increment 256: the kit's tinted tiles, the inbox in the centre and its rail on the right. -->
    <ds-dashboard-grid railLabel="Inbox at a glance">
      @if (page()) {
        <ds-kpi-row kpis fit label="Inbox at a glance" [tiles]="glance()" />
      }
      <div class="inbox-tabs">
        <div class="tabs" role="tablist" aria-label="Notification source">
          @for (t of tabs; track t.key) {
            <button
              type="button"
              role="tab"
              class="tab"
              [id]="'tab-' + t.key"
              [attr.aria-selected]="source() === t.key"
              aria-controls="inbox-panel"
              (click)="setSource(t.key)"
            >
              {{ t.label }}
            </button>
          }
        </div>
        <section id="inbox-panel" role="tabpanel" [attr.aria-labelledby]="'tab-' + source()" class="ds-card">
          <div class="ds-card-body">
            <div class="bar">
              <div class="ds-field filter">
                <label for="inbox-state">Show</label>
                <select id="inbox-state" [ngModel]="state()" (ngModelChange)="setState($event)">
                  <option value="all">All</option>
                  <option value="unread">Unread</option>
                  <option value="read">Read</option>
                </select>
              </div>
              <p class="ds-muted counts">
                {{ page()?.unread ?? 0 }} unread · {{ page()?.total ?? 0 }} shown here
              </p>
              <div class="actions">
                <button
                  type="button"
                  class="ds-btn small"
                  [disabled]="!selected().size"
                  (click)="act('read')"
                >
                  Mark read
                </button>
                <button
                  type="button"
                  class="ds-btn small"
                  [disabled]="!selected().size"
                  (click)="act('unread')"
                >
                  Mark unread
                </button>
                <button
                  type="button"
                  class="ds-btn small"
                  [disabled]="!selected().size"
                  (click)="act('dismiss')"
                >
                  Delete selected
                </button>
              </div>
            </div>
            <div class="wrap" tabindex="0" role="region" aria-labelledby="inbox-caption">
              <table class="inbox">
                <caption id="inbox-caption">
                  {{
                    source() === 'system' ? 'System alerts' : 'Alerts from external entities'
                  }}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">
                      <input
                        type="checkbox"
                        aria-label="Select all on this page"
                        [checked]="allSelected()"
                        [disabled]="!items().length"
                        (change)="toggleAll()"
                      />
                    </th>
                    <th scope="col">Notification</th>
                    <th scope="col">Type</th>
                    <th scope="col" class="ds-nowrap">Case number</th>
                    <th scope="col" class="ds-nowrap">Received on</th>
                    <th scope="col" class="ds-nowrap">Due date</th>
                    <th scope="col">Priority</th>
                    <th scope="col">Read</th>
                  </tr>
                </thead>
                <tbody>
                  @for (n of items(); track n.id) {
                    <tr [class.unread]="!n.read">
                      <td>
                        <input
                          type="checkbox"
                          [attr.aria-label]="'Select ' + n.subject"
                          [checked]="selected().has(n.id)"
                          (change)="toggle(n.id)"
                        />
                      </td>
                      <td>
                        <a [href]="n.link" (click)="open($event, n)">{{ n.subject }}</a>
                        <div class="ds-muted small">{{ n.body }}</div>
                      </td>
                      <td>{{ n.typeLabel }}</td>
                      <td class="ds-nowrap">{{ n.recordLabel ?? '' }}</td>
                      <td class="ds-nowrap">
                        <time>{{ dateTime(n.receivedAt) }}</time>
                      </td>
                      <td class="ds-nowrap">{{ n.dueAt ? date(n.dueAt) : '' }}</td>
                      <!-- Increment 256: priority and read state as pills (the words carry the meaning). -->
                      <td>
                        <ds-status-chip [label]="priority(n.priority)" [tone]="priorityTone(n.priority)" />
                      </td>
                      <td>
                        <ds-status-chip
                          [label]="n.read ? 'Read' : 'Unread'"
                          [tone]="n.read ? 'neutral' : 'info'"
                        />
                      </td>
                    </tr>
                  } @empty {
                    <tr>
                      <td colspan="8" class="ds-muted">
                        {{ loading() ? 'Loading…' : 'No notifications here.' }}
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            <nav class="pager" aria-label="Notification pages">
              <button
                type="button"
                class="ds-btn small"
                [disabled]="pageNo() <= 1"
                (click)="go(pageNo() - 1)"
              >
                Previous
              </button>
              <span>Page {{ pageNo() }} of {{ pages() }}</span>
              <button
                type="button"
                class="ds-btn small"
                [disabled]="pageNo() >= pages()"
                (click)="go(pageNo() + 1)"
              >
                Next
              </button>
            </nav>
          </div>
        </section>
      </div>
      <ccwis-notifications-glance
        rail
        [items]="items()"
        [ready]="!!page()"
        [unreadOnly]="state() === 'unread'"
        (showUnread)="setState('unread')"
      />
    </ds-dashboard-grid>
  `,
  styleUrl: './notifications.component.css',
})
export class NotificationsComponent implements OnInit {
  private readonly api = inject(NotificationsApi);
  private readonly router = inject(Router);
  protected readonly tabs: { key: Source; label: string }[] = [
    { key: 'system', label: 'System alerts' },
    { key: 'external', label: 'Alerts from external entities' },
  ];
  protected readonly source = signal<Source>('system');
  protected readonly state = signal<State>('all');
  protected readonly pageNo = signal(1);
  protected readonly page = signal<NotificationPage | null>(null);
  protected readonly loading = signal(true);
  protected readonly selected = signal<ReadonlySet<string>>(new Set());
  protected readonly notice = signal('');
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly items = computed(() => this.page()?.items ?? []);
  protected readonly pages = computed(() => Math.max(1, Math.ceil((this.page()?.total ?? 0) / PAGE_SIZE)));
  protected readonly allSelected = computed(
    () => !!this.items().length && this.items().every((n) => this.selected().has(n.id)),
  );
  /** Increment 197: the inbox figures (notification-figures.ts, unit tested). */
  protected readonly glance = computed(() => inboxGlance(this.page(), Date.now()));
  protected readonly date = shortDate;
  protected readonly dateTime = shortDateTime;
  protected readonly priority = (p: string) => PRIORITY[p] ?? p;
  protected readonly priorityTone = (p: string): Tone => PRIORITY_TONE[p] ?? 'neutral';

  ngOnInit(): void {
    void this.load();
  }

  protected setSource(s: Source): void {
    this.source.set(s);
    this.pageNo.set(1);
    void this.load();
  }

  protected setState(s: State): void {
    this.state.set(s);
    this.pageNo.set(1);
    void this.load();
  }

  protected go(n: number): void {
    this.pageNo.set(n);
    void this.load();
  }

  protected toggle(id: string): void {
    const next = new Set(this.selected());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.selected.set(next);
  }

  protected toggleAll(): void {
    this.selected.set(this.allSelected() ? new Set() : new Set(this.items().map((n) => n.id)));
  }

  protected async open(e: Event, n: NotificationItem): Promise<void> {
    e.preventDefault();
    try {
      const opened = await this.api.open(n.id);
      await this.router.navigateByUrl(opened.link);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected async act(action: 'read' | 'unread' | 'dismiss'): Promise<void> {
    this.problem.set(null);
    try {
      const r = await this.api.change(action, [...this.selected()]);
      const what = action === 'dismiss' ? 'deleted' : action === 'read' ? 'marked read' : 'marked unread';
      this.notice.set(`${r.changed} ${r.changed === 1 ? 'notification' : 'notifications'} ${what}.`);
      this.selected.set(new Set());
      await this.load();
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  private async load(): Promise<void> {
    this.loading.set(true);
    try {
      this.page.set(
        await this.api.list({
          state: this.state(),
          source: this.source(),
          page: this.pageNo(),
          pageSize: PAGE_SIZE,
        }),
      );
      this.problem.set(null);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.loading.set(false);
    }
  }
}
