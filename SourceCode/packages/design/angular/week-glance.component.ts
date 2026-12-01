import { ChangeDetectionStrategy, Component, computed, input, model } from '@angular/core';
import { IconComponent } from './icon.component';
import { SectionCardComponent } from './section-card.component';

/** One day box of the week at a glance. */
export interface GlanceDay {
  /** yyyy-mm-dd (agency calendar). */
  readonly date: string;
  readonly count: number;
  readonly today: boolean;
}

const DAY = 86_400_000;
const at = (date: string) => new Date(`${date}T12:00:00Z`);

/**
 * Increment 251 (look kit; "My week at a glance" of increment 224): a rail card with week arrows
 * and one box per day (Monday to Friday) with the count due that day; today is filled navy and
 * marked `aria-current="date"`. The page counts the days from its own data; `offset` (two-way) is
 * the week shown, 0 for this week, and the arrows move it. Each box reads in full to assistive
 * technology ("Wednesday, November 5: 2 due (today)").
 *
 * Increment 261: the arrows are named by `previousLabel` and `nextLabel`, by default "Show the week
 * before" and "Show the week after". The old names ("Previous week", "Next week") were found by a
 * page's own lookups of its Previous and Next buttons (a Playwright name matches a substring), so
 * a record with section-form steppers could not show the week. Neither default contains "Next" or
 * "Previous"; keep it that way when you pass your own.
 */
@Component({
  selector: 'ds-week-glance',
  imports: [IconComponent, SectionCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-section-card [heading]="heading()" [level]="level()" dense>
      <div class="week-nav">
        <button type="button" class="icon-btn" (click)="offset.set(offset() - 1)">
          <ds-icon name="chevron_left" [size]="20" /><span class="sr-only">{{ previousLabel() }}</span>
        </button>
        <span class="range" aria-live="polite">{{ range() }}</span>
        <button type="button" class="icon-btn" (click)="offset.set(offset() + 1)">
          <ds-icon name="chevron_right" [size]="20" /><span class="sr-only">{{ nextLabel() }}</span>
        </button>
      </div>
      <ol class="days">
        @for (d of days(); track d.date) {
          <li [class.today]="d.today" [attr.aria-current]="d.today ? 'date' : null">
            <span class="wd" aria-hidden="true">{{ weekday(d.date) }}</span>
            <span class="md" aria-hidden="true">{{ dayText(d.date) }}</span>
            <span class="n" aria-hidden="true">{{ d.count }}</span>
            <span class="sr-only"
              >{{ weekdayLong(d.date) }}: {{ d.count }} {{ unit() }}{{ d.today ? ' (today)' : '' }}</span
            >
          </li>
        }
      </ol>
      @if (note()) {
        <p class="note">{{ note() }}</p>
      }
    </ds-section-card>
  `,
  styles: `
    :host {
      display: block;
    }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
    .week-nav {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2);
    }
    .icon-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: var(--target-min);
      min-height: var(--target-min);
      color: var(--primary-dark);
      background: none;
      border: 0;
      border-radius: var(--radius-md);
      cursor: pointer;
    }
    .icon-btn:hover {
      background: var(--primary-subtle);
    }
    .range {
      font-weight: 700;
      font-size: var(--text-sm);
    }
    .days {
      list-style: none;
      margin: var(--space-2) 0 0;
      padding: 0;
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: var(--space-1);
    }
    .days li {
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: var(--space-2) 0;
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      background: var(--surface);
      font-size: var(--text-xs);
      line-height: 1.3;
    }
    .days .n {
      font-size: var(--text-lg);
      font-weight: 700;
    }
    .days li.today {
      color: var(--nav-text);
      background: var(--primary-darker);
      border-color: var(--primary-darker);
    }
    .note {
      margin: var(--space-2) 0 0;
      color: var(--muted);
      font-size: var(--text-xs);
    }
  `,
})
export class WeekGlanceComponent {
  readonly heading = input<string>('My week at a glance');
  readonly level = input<2 | 3>(2);
  readonly days = input.required<readonly GlanceDay[]>();
  /** The week shown: 0 this week, -1 the week before (two-way). */
  readonly offset = model(0);
  /** The word after each day's count, e.g. "due". */
  readonly unit = input<string>('due');
  readonly note = input<string>('');
  /** The left arrow's accessible name (increment 261). */
  readonly previousLabel = input<string>('Show the week before');
  /** The right arrow's accessible name (increment 261). */
  readonly nextLabel = input<string>('Show the week after');

  /** "Nov 3 – Nov 9, 2026": Monday to Sunday of the week shown. */
  protected readonly range = computed(() => {
    const first = this.days()[0]?.date;
    if (!first) return '';
    const sunday = new Date(at(first).getTime() + 6 * DAY);
    return `${this.dayText(first)} – ${this.dayText(sunday.toISOString().slice(0, 10))}, ${sunday.getUTCFullYear()}`;
  });

  protected dayText(date: string): string {
    return at(date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
  }
  protected weekday(date: string): string {
    return at(date).toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' });
  }
  protected weekdayLong(date: string): string {
    return at(date).toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      timeZone: 'UTC',
    });
  }
}
