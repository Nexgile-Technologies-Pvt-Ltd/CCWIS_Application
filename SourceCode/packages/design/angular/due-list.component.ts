import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { Tone } from './status-chip.component';

/** One item due on a record: what, the due words ("4 days overdue") and when. */
export interface DueListItem {
  readonly key: string;
  readonly title: string;
  /** The due words in the pill, from `dueInfo` ("4 days overdue", "56 days left"). */
  readonly label: string;
  readonly tone: Tone;
  /** The due date line, e.g. "Due Nov 2, 7:48 PM". */
  readonly when: string;
}

/**
 * 2026-11-06 (record mockup approved by the product owner): the "What is due" list of a record's
 * rail. Each item: a dot in its tone (decorative), the title, the due words in a pill and the due
 * date. The words carry the meaning, never the colour alone. Draws `empty` when there is nothing.
 */
@Component({
  selector: 'ds-due-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul class="due-list">
      @for (d of items(); track d.key) {
        <li>
          <span [class]="'dot tone-' + d.tone" aria-hidden="true"></span>
          <span class="text">
            <span class="title">{{ d.title }}</span>
            <span [class]="'ds-pill tone-' + d.tone">{{ d.label }}</span>
            <span class="when">{{ d.when }}</span>
          </span>
        </li>
      } @empty {
        <li class="empty">{{ empty() }}</li>
      }
    </ul>
  `,
  styles: `
    .due-list {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    li {
      display: flex;
      gap: var(--space-2);
      align-items: flex-start;
      padding: var(--space-2) 0;
      border-bottom: 1px solid var(--border);
      font-size: var(--text-sm);
    }
    li:last-child {
      border-bottom: 0;
    }
    .dot {
      flex: none;
      width: 0.65rem;
      height: 0.65rem;
      margin-top: 0.35rem;
      border-radius: 50%;
      background: var(--muted);
    }
    .dot.tone-error {
      background: var(--error);
    }
    .dot.tone-warning {
      background: var(--warning);
    }
    .dot.tone-info {
      background: var(--info);
    }
    .dot.tone-success {
      background: var(--success);
    }
    .text {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 0.2rem;
      min-width: 0;
    }
    .title {
      font-weight: 600;
    }
    .when {
      color: var(--muted);
      font-size: var(--text-xs);
    }
    .empty {
      color: var(--muted);
    }
  `,
})
export class DueListComponent {
  readonly items = input.required<readonly DueListItem[]>();
  readonly empty = input<string>('Nothing due.');
}
