import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { IconComponent } from './icon.component';
import { SectionCardComponent } from './section-card.component';

/** One recent item: a record or an event, with where it opens. */
export interface RecentItem {
  readonly key: string;
  /** The linked words, e.g. a report number, or the event. */
  readonly title: string;
  /** Where the title opens; none for an event that has no page. */
  readonly link?: string | readonly unknown[];
  /** The second line, e.g. "Waiting for screening • Updated Nov 4, 2026, 10:15". */
  readonly detail?: string;
  /** The list variant's icon (a document by default). */
  readonly icon?: string;
}

/**
 * Increment 251 (look kit; "Recent reports" and "Recent activity" of increment 224): the rail card
 * of the latest records or events, newest first, from data the page already loads.
 *
 * - `variant="list"` (default): a document icon, the linked title and a second line.
 * - `variant="timeline"`: a vertical line with a dot per event (event, then "time · by whom").
 * - `allLabel` and `allLink` add a header link ("All reports") only when that page exists.
 * - `empty` is said when there is nothing yet.
 */
@Component({
  selector: 'ds-recent-activity',
  imports: [IconComponent, NgTemplateOutlet, RouterLink, SectionCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-section-card [heading]="heading()" [level]="level()" dense>
      @if (allLabel() && allLink()) {
        <a actions [routerLink]="allLink()">{{ allLabel() }}</a>
      }
      @if (variant() === 'timeline') {
        <ol class="line">
          @for (i of items(); track i.key) {
            <li>
              <span class="dot" aria-hidden="true"></span>
              <span class="what">
                <ng-container *ngTemplateOutlet="title; context: { $implicit: i }" />
                @if (i.detail) {
                  <span class="detail">{{ i.detail }}</span>
                }
              </span>
            </li>
          } @empty {
            <li class="empty">{{ empty() }}</li>
          }
        </ol>
      } @else {
        <ul class="recent">
          @for (i of items(); track i.key) {
            <li>
              <ds-icon [name]="i.icon ?? 'topic'" [size]="20" />
              <span class="what">
                <ng-container *ngTemplateOutlet="title; context: { $implicit: i }" />
                @if (i.detail) {
                  <span class="detail">{{ i.detail }}</span>
                }
              </span>
            </li>
          } @empty {
            <li class="empty">{{ empty() }}</li>
          }
        </ul>
      }
    </ds-section-card>
    <ng-template #title let-i>
      @if (i.link) {
        <a [routerLink]="i.link">{{ i.title }}</a>
      } @else {
        <strong>{{ i.title }}</strong>
      }
    </ng-template>
  `,
  styles: `
    :host {
      display: block;
    }
    ul,
    ol {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .recent li {
      display: flex;
      gap: var(--space-2);
      align-items: flex-start;
      padding: var(--space-2) 0;
      border-bottom: 1px solid var(--border);
    }
    .recent li:last-child {
      border-bottom: 0;
    }
    .what {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .what a {
      font-weight: 700;
    }
    .detail {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--muted);
      font-size: var(--text-xs);
    }
    .empty {
      color: var(--muted);
      padding: var(--space-3) 0;
    }
    /* The timeline variant: a line down the left with a dot per event. */
    .line li {
      position: relative;
      display: flex;
      gap: var(--space-3);
      padding: 0 0 var(--space-3);
    }
    .line li:not(.empty)::before {
      content: '';
      position: absolute;
      left: 0.3rem;
      top: 0.9rem;
      bottom: 0;
      border-left: 2px solid var(--border);
    }
    .line li:last-child::before {
      display: none;
    }
    .dot {
      flex: none;
      width: 0.75rem;
      height: 0.75rem;
      margin-top: 0.3rem;
      border-radius: 50%;
      background: var(--primary);
      box-shadow: 0 0 0 3px var(--primary-subtle);
    }
  `,
})
export class RecentActivityComponent {
  readonly heading = input<string>('Recent activity');
  readonly level = input<2 | 3>(2);
  readonly items = input.required<readonly RecentItem[]>();
  readonly variant = input<'list' | 'timeline'>('list');
  readonly allLabel = input<string>('');
  readonly allLink = input<string | readonly unknown[]>('');
  readonly empty = input<string>('Nothing yet.');
}
