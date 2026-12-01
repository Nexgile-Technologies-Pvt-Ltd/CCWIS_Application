import { ChangeDetectionStrategy, Component, inject, type OnInit, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IconComponent, shortDateTime } from '@ccwis/design/angular';
import { type NotificationItem, NotificationsApi } from '../api/notifications-api';
import { Disclosure, PANEL_STYLES } from './disclosure';

/**
 * Increment 157 (CJAMS header bell with a count badge, video 1 f0003); increment 162: the bell is
 * the user's notification inbox. The badge counts unread notifications (CJAMS shows a count such as
 * 485); the panel lists the latest, unread ones marked, each opening its record (and marking it
 * read), with "Mark all read" and a link to the full inbox.
 */
@Component({
  selector: 'ccwis-notification-bell',
  imports: [IconComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      #toggle
      type="button"
      class="toggle bell"
      aria-haspopup="true"
      [attr.aria-expanded]="open()"
      aria-controls="notification-panel"
      [attr.aria-label]="'Notifications, ' + unread() + ' unread'"
      (click)="flip()"
    >
      <ds-icon name="notifications" [size]="22" />
      @if (unread()) {
        <span class="count" aria-hidden="true">{{ unread() > 99 ? '99+' : unread() }}</span>
      }
    </button>
    @if (open()) {
      <div id="notification-panel" class="panel" role="region" aria-label="Notifications">
        <!-- UI refresh 2026-11: the head and the footer stay in view while the list scrolls. -->
        <div class="head">
          <h2>
            Notifications <span class="unread-pill">({{ unread() }} unread)</span>
          </h2>
          @if (unread()) {
            <button type="button" class="ds-btn small" (click)="markAllRead()">Mark all read</button>
          }
        </div>
        @if (failed()) {
          <p class="ds-muted state">Notifications could not be loaded. Try again later.</p>
        } @else {
          <ul class="list">
            @for (n of items(); track n.id) {
              <li [class.unread]="!n.read">
                <span class="dot" aria-hidden="true"></span>
                <span class="body">
                  <a [href]="n.link" (click)="go($event, n)">
                    @if (!n.read) {
                      <span class="sr-only">Unread: </span>
                    }
                    {{ n.subject }}
                  </a>
                  <span class="meta"
                    ><span class="type">{{ n.typeLabel }}</span> · <time>{{ when(n.receivedAt) }}</time></span
                  >
                </span>
              </li>
            } @empty {
              <li class="ds-muted empty">You have no notifications.</li>
            }
          </ul>
        }
        <p class="all">
          <a routerLink="/app/notifications" (click)="close()"
            ><ds-icon name="notifications" [size]="16" /> All notifications</a
          >
          <a routerLink="/app/notifications/preferences" (click)="close()"
            ><ds-icon name="settings" [size]="16" /> Preferences</a
          >
        </p>
      </div>
    }
  `,
  styles: `
    ${PANEL_STYLES}
    .bell {
      position: relative;
    }
    .count {
      position: absolute;
      top: -0.3rem;
      right: -0.4rem;
      min-width: 1.3rem;
      padding: 0 0.3rem;
      border-radius: 999px;
      background: var(--error);
      color: var(--bg);
      font-size: 0.75rem;
      font-weight: 700;
      line-height: 1.3rem;
      text-align: center;
    }
    /* UI refresh 2026-11: a wider panel whose list scrolls between a fixed head and footer. */
    .panel {
      width: min(26rem, calc(100vw - 2rem));
      max-width: none;
      padding: 0;
      display: flex;
      flex-direction: column;
      max-height: min(32rem, calc(100vh - 6rem));
      overflow: hidden;
      border-color: var(--line, var(--border));
    }
    .head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.5rem;
      padding: 0.75rem 1rem;
      border-bottom: 1px solid var(--line, var(--border));
      background: var(--surface-raised, var(--bg));
    }
    .head h2 {
      margin: 0;
      font-size: var(--text-md);
    }
    .unread-pill {
      font-weight: 600;
      font-size: var(--text-sm);
      color: var(--muted);
    }
    .list {
      flex: 1 1 auto;
      overflow-y: auto;
      overscroll-behavior: contain;
      margin: 0;
      padding: 0.25rem 0;
      list-style: none;
    }
    li {
      display: grid;
      grid-template-columns: 0.75rem 1fr;
      gap: 0.5rem;
      align-items: start;
      padding: 0.6rem 1rem;
      border-bottom: 1px solid var(--line-soft, var(--border));
    }
    li:last-child {
      border-bottom: 0;
    }
    li:hover {
      background: var(--hover, var(--bg-alt));
    }
    li.unread {
      background: color-mix(in srgb, var(--primary) 5%, var(--bg));
    }
    /* Unread: a dot, bold text and screen-reader text (never colour alone). */
    .dot {
      width: 0.55rem;
      height: 0.55rem;
      margin-top: 0.45rem;
      border-radius: 50%;
    }
    li.unread .dot {
      background: var(--primary);
    }
    .body {
      display: flex;
      flex-direction: column;
      gap: 0.15rem;
      min-width: 0;
    }
    .body a {
      overflow-wrap: anywhere;
      line-height: 1.35;
    }
    li.unread a {
      font-weight: 700;
    }
    .meta {
      font-size: var(--text-xs);
      color: var(--muted);
    }
    .meta time {
      white-space: nowrap;
    }
    li.empty,
    .state {
      display: block;
      padding: 1rem;
      margin: 0;
    }
    .all {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem 1.25rem;
      margin: 0;
      padding: 0.6rem 1rem;
      border-top: 1px solid var(--line, var(--border));
      background: var(--surface-raised, var(--bg));
    }
    .all a {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      min-height: 1.5rem;
      font-weight: 600;
    }
  `,
})
export class NotificationBellComponent extends Disclosure implements OnInit {
  private readonly api = inject(NotificationsApi);
  private readonly router = inject(Router);
  protected readonly items = signal<NotificationItem[]>([]);
  protected readonly unread = signal(0);
  protected readonly failed = signal(false);
  protected readonly when = shortDateTime;

  ngOnInit(): void {
    void this.api
      .unreadCount()
      .then((c) => this.unread.set(c.unread))
      .catch(() => this.unread.set(0));
  }

  protected override opened(): void {
    void this.load();
  }

  protected async go(e: Event, n: NotificationItem): Promise<void> {
    e.preventDefault();
    this.close();
    const opened = await this.api.open(n.id).catch(() => ({ link: n.link }));
    if (!n.read) this.unread.set(Math.max(0, this.unread() - 1));
    await this.router.navigateByUrl(opened.link);
  }

  protected async markAllRead(): Promise<void> {
    const r = await this.api.change('read', 'all').catch(() => null);
    if (r) {
      this.unread.set(r.unread);
      await this.load();
    }
  }

  private async load(): Promise<void> {
    try {
      const page = await this.api.list({ state: 'all', page: 1, pageSize: 8 });
      this.items.set(page.items);
      this.unread.set(page.unread);
      this.failed.set(false);
    } catch {
      this.failed.set(true);
    }
  }
}
