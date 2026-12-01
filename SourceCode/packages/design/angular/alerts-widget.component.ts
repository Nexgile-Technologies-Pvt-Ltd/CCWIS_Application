import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { IconComponent } from './icon.component';
import { SectionCardComponent } from './section-card.component';
import type { Tone } from './status-chip.component';

/** One alert or flag on a record (safety, restriction, due work, legal status). */
export interface WidgetAlert {
  readonly key: string;
  readonly tone: Tone;
  readonly title: string;
  readonly detail?: string;
  readonly icon?: string;
}

const TONE_WORD: Record<Tone, string> = {
  error: 'Critical',
  warning: 'Caution',
  info: 'Note',
  success: 'Done',
  neutral: 'Note',
};
const TONE_ICON: Record<Tone, string> = {
  error: 'error',
  warning: 'warning',
  info: 'info',
  success: 'check_circle',
  neutral: 'flag',
};

/**
 * Alerts and flags widget (increment 192): what a worker must not miss on this record — worker
 * safety, restricted access, overdue work, legal or sealed status — most severe first. The tone is
 * spoken ("Critical:") and drawn (icon and fill), never colour alone.
 */
@Component({
  selector: 'ds-alerts-widget',
  imports: [IconComponent, SectionCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-section-card [heading]="heading()" [count]="alerts().length" [level]="level()" dense>
      <ul class="alerts">
        @for (a of sorted(); track a.key) {
          <li [class]="'alert tone-' + a.tone">
            <ds-icon [name]="a.icon ?? icon(a.tone)" [size]="18" />
            <span class="text">
              <strong
                ><span class="sr-only">{{ word(a.tone) }}: </span>{{ a.title }}</strong
              >
              @if (a.detail) {
                <span class="detail">{{ a.detail }}</span>
              }
            </span>
          </li>
        } @empty {
          <li class="empty">{{ empty() }}</li>
        }
      </ul>
    </ds-section-card>
  `,
  styles: `
    .alerts {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
    }
    .alert {
      display: flex;
      gap: var(--space-2);
      align-items: flex-start;
      padding: var(--space-2);
      border-radius: var(--radius-md);
      border-left: 0.25rem solid var(--border);
      background: var(--surface-sunken);
      color: var(--text);
      font-size: var(--text-sm);
    }
    .tone-error {
      background: var(--error-subtle);
      border-left-color: var(--error);
    }
    .tone-warning {
      background: var(--warning-subtle);
      border-left-color: var(--warning);
    }
    .tone-info {
      background: var(--info-subtle);
      border-left-color: var(--info);
    }
    .tone-success {
      background: var(--success-subtle);
      border-left-color: var(--success);
    }
    .text {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .detail {
      color: var(--muted);
      font-size: var(--text-xs);
    }
    .empty {
      color: var(--muted);
      font-size: var(--text-sm);
    }
  `,
})
export class AlertsWidgetComponent {
  readonly heading = input<string>('Alerts and flags');
  readonly level = input<2 | 3>(2);
  readonly alerts = input.required<readonly WidgetAlert[]>();
  readonly empty = input<string>('No alerts or flags.');
  protected word(t: Tone): string {
    return TONE_WORD[t];
  }
  protected icon(t: Tone): string {
    return TONE_ICON[t];
  }
  protected sorted(): WidgetAlert[] {
    const rank: Record<Tone, number> = { error: 0, warning: 1, info: 2, neutral: 3, success: 4 };
    return [...this.alerts()].sort((a, b) => rank[a.tone] - rank[b.tone]);
  }
}
