import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** Work due on one calendar day. */
export interface DueDay {
  /** ISO date, yyyy-mm-dd. */
  readonly date: string;
  readonly count: number;
}

const DAY = 86_400_000;

/**
 * Due strip (increment 192, "Role dashboards"): the next days as a compact calendar with the
 * number of items due on each, plus what is already overdue. Each day is a list item with its
 * full text ("Wed Nov 4: 3 due"), so the strip reads the same without the visual grid.
 */
@Component({
  selector: 'ds-due-strip',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ol class="days" [attr.aria-label]="label()">
      @if (overdue() > 0) {
        <li class="day overdue">
          <span class="dow">Overdue</span>
          <span class="n">{{ overdue() }}</span>
          <span class="sr-only"> items</span>
        </li>
      }
      @for (d of days(); track d.date; let first = $first) {
        <li class="day" [class.today]="first" [class.busy]="d.count > 0">
          <span class="dow">{{ first ? 'Today' : d.dow }}</span>
          <span class="dom">{{ d.dom }}</span>
          <span class="n">{{ d.count }}<span class="sr-only"> due</span></span>
        </li>
      }
    </ol>
  `,
  styles: `
    :host {
      display: block;
    }
    .days {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 3.25rem), 1fr));
      gap: var(--space-1);
    }
    .day {
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: var(--space-1) var(--space-1) var(--space-2);
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      background: var(--surface);
      font-size: var(--text-xs);
      color: var(--muted);
    }
    .dom {
      font-size: var(--text-sm);
      color: var(--text);
    }
    .n {
      font-size: var(--text-lg);
      font-weight: 700;
      color: var(--text);
    }
    .busy {
      background: var(--primary-subtle);
    }
    .today {
      border: 2px solid var(--primary);
    }
    .overdue {
      background: var(--error-subtle);
      border-color: var(--error);
    }
  `,
})
export class DueStripComponent {
  readonly label = input<string>('Due in the next days');
  /** Counts per day; days without an entry show 0. */
  readonly due = input.required<readonly DueDay[]>();
  readonly overdue = input<number>(0);
  /** The first day (today), yyyy-mm-dd, from the injected clock of the page. */
  readonly from = input.required<string>();
  readonly span = input<number>(7);
  protected readonly days = computed(() => {
    const start = Date.parse(`${this.from()}T12:00:00Z`);
    const counts = new Map(this.due().map((d) => [d.date, d.count]));
    return Array.from({ length: this.span() }, (_, i) => {
      const at = new Date(start + i * DAY);
      const date = at.toISOString().slice(0, 10);
      return {
        date,
        dow: at.toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' }),
        dom: at.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }),
        count: counts.get(date) ?? 0,
      };
    });
  });
}
