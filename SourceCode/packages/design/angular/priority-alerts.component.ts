import { NgTemplateOutlet } from '@angular/common';
import { booleanAttribute, ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconComponent } from './icon.component';
import { SectionCardComponent } from './section-card.component';

/** One priority alert: what needs attention, how much, and where to act on it. */
export interface PriorityAlert {
  readonly key: string;
  readonly title: string;
  /** The count in words, e.g. "2 of your reports have an immediate response." */
  readonly detail: string;
  /**
   * Where to act on it. Increment 255 (append): without a link the alert is a button and the card
   * emits `chosen` with its key (the person profile opens a section in place).
   */
  readonly link?: string | readonly unknown[];
  readonly fragment?: string;
}

/**
 * Increment 251 (look kit; "Priority alerts" of increment 224's Workspace): the pink rail card.
 * Each alert is one link with a warning icon, its title (spoken as "Critical: …"), the count in
 * words and a chevron. The card is hidden when there are no alerts: never an empty card, never an
 * invented alert. The heading's count is the number of alert kinds. A record's flags without a
 * place to go (safety, restriction) use `ds-alerts-widget` instead.
 */
@Component({
  selector: 'ds-priority-alerts',
  imports: [IconComponent, NgTemplateOutlet, RouterLink, SectionCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.wrap]': 'wrap()' },
  template: `
    @if (alerts().length) {
      <ds-section-card [heading]="heading()" [level]="level()" [count]="alerts().length" dense>
        <ul class="alert-list">
          @for (a of alerts(); track a.key) {
            <li>
              @if (a.link) {
                <a [routerLink]="a.link" [fragment]="a.fragment">
                  <ng-container *ngTemplateOutlet="body; context: { $implicit: a }" />
                </a>
              } @else {
                <button type="button" (click)="chosen.emit(a.key)">
                  <ng-container *ngTemplateOutlet="body; context: { $implicit: a }" />
                </button>
              }
            </li>
          }
        </ul>
      </ds-section-card>
    }
    <ng-template #body let-a>
      <ds-icon name="warning" [size]="20" />
      <span class="text">
        <strong><span class="sr-only">Critical: </span>{{ a.title }}</strong>
        <span class="detail">{{ a.detail }}</span>
      </span>
      <ds-icon name="chevron_right" [size]="18" />
    </ng-template>
  `,
  styles: `
    :host {
      display: block;
    }
    /* Hidden when there are no alerts, so the rail keeps no gap for it. */
    :host:empty {
      display: none;
    }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
    .alert-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
    }
    .alert-list a,
    .alert-list button {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      /* Unified pass (board "Priority alerts"): a tinted callout with a 4px bar at the start. */
      min-height: var(--target-min);
      padding: var(--space-2) var(--space-3);
      color: var(--text);
      text-decoration: none;
      background: var(--error-subtle);
      border: 1px solid color-mix(in srgb, var(--error) 40%, transparent);
      border-left: 0.25rem solid var(--error);
      border-radius: var(--radius-md);
    }
    .alert-list button {
      width: 100%;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .alert-list a:hover .text strong,
    .alert-list button:hover .text strong {
      text-decoration: underline;
    }
    .alert-list ds-icon:first-child {
      flex: none;
      color: var(--error);
    }
    .alert-list ds-icon:last-child {
      flex: none;
      color: var(--muted);
    }
    .text {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 0;
      font-size: var(--text-sm);
    }
    /* Unified pass: the count in words wraps rather than being cut off, in body colour on the tint. */
    .detail {
      min-width: 0;
      overflow-wrap: anywhere;
      color: var(--text);
      font-size: var(--text-xs);
    }
    /* Increment 258 (append): a long detail (an agency's banner text) wraps instead of an ellipsis. */
    :host(.wrap) .detail {
      white-space: normal;
      overflow: visible;
      font-size: var(--text-sm);
      color: var(--text);
    }
  `,
})
export class PriorityAlertsComponent {
  readonly heading = input<string>('Priority alerts');
  readonly level = input<2 | 3>(2);
  readonly alerts = input.required<readonly PriorityAlert[]>();
  /**
   * Increment 258 (append): show the whole detail, wrapped, instead of one line with an ellipsis
   * (an alert in a record section whose words are the agency's own banner text). Default off.
   */
  readonly wrap = input(false, { transform: booleanAttribute });
  /** Increment 255: an alert without a link was chosen (its key). */
  readonly chosen = output<string>();
}
