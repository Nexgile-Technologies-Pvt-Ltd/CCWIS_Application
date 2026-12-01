import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
  signal,
} from '@angular/core';
import { inlineCase } from './inline-case';
import { shortDate, shortDateTime } from './due';
import { IconComponent } from './icon.component';
import type { Tone } from './status-chip.component';

export interface TimelineEntry {
  readonly at: string;
  readonly title: string;
  readonly detail: string;
  readonly category: string;
  readonly icon: string;
  readonly tone: Tone;
}

/**
 * The one timeline component (engineering-standard §5a "History and timeline"): status history,
 * contacts, assessments and approvals from the audit stream, newest first, filterable by category.
 *
 * Increment 192 (the activity timeline in a record's left rail): `compact` draws one narrow column
 * with the time under each event, `limit` shows the newest events with a button for the rest, and
 * `historyLabel` adds a button (`fullHistory`) that lets the page open its full History section.
 */
@Component({
  selector: 'ds-timeline',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.compact]': 'compact()' },
  template: `
    @if (filterable()) {
      <div class="filters" role="group" [attr.aria-label]="'Filter the ' + lower(label())">
        @for (c of categories(); track c) {
          <button type="button" class="chip" [attr.aria-pressed]="filter() === c" (click)="filter.set(c)">
            {{ c }}
          </button>
        }
      </div>
    }
    <p class="sr-only" aria-live="polite">{{ visible().length }} of {{ entries().length }} events shown</p>
    <ol class="events" [attr.aria-label]="label()">
      @for (e of visible(); track $index) {
        <li class="event">
          <span class="when">{{ when(e.at) }}</span>
          <span class="dot" [class]="'dot tone-' + e.tone"><ds-icon [name]="e.icon" [size]="16" /></span>
          <div class="what">
            <span class="title">{{ e.title }}</span>
            @if (e.detail) {
              <span class="detail">{{ e.detail }}</span>
            }
          </div>
        </li>
      } @empty {
        <li class="empty">Nothing recorded yet.</li>
      }
    </ol>
    @if (hidden() > 0 || historyLabel()) {
      <div class="more">
        @if (hidden() > 0) {
          <button type="button" class="link" (click)="expanded.set(true)">
            Show {{ hidden() }} earlier<span class="sr-only"> events</span>
          </button>
        }
        @if (historyLabel()) {
          <button type="button" class="link" (click)="fullHistory.emit()">{{ historyLabel() }}</button>
        }
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .filters {
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
      margin-bottom: 0.75rem;
    }
    .chip {
      font: inherit;
      font-size: 0.85rem;
      border: 1px solid var(--border);
      background: var(--bg);
      color: var(--text);
      border-radius: 999px;
      padding: 0.15rem 0.7rem;
      cursor: pointer;
    }
    .chip[aria-pressed='true'] {
      background: var(--primary);
      border-color: var(--primary);
      color: var(--bg);
      font-weight: 700;
    }
    .events {
      list-style: none;
      margin: 0;
      padding: 0;
      position: relative;
    }
    .event {
      display: grid;
      grid-template-columns: 7.5rem 2rem minmax(0, 1fr);
      gap: 0.5rem;
      padding: 0.55rem 0;
      align-items: start;
    }
    .when {
      color: var(--muted);
      font-size: 0.85rem;
      padding-top: 0.2rem;
      font-variant-numeric: tabular-nums;
    }
    /* Unified pass: a hairline between events, so each reads as one item. */
    .event + .event {
      border-top: 1px solid var(--line-soft);
    }
    .dot {
      width: 1.9rem;
      height: 1.9rem;
      border-radius: 50%;
      border: 2px solid var(--info);
      color: var(--info);
      background: var(--bg);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      position: relative;
    }
    .dot.tone-success {
      border-color: var(--success);
      color: var(--success);
    }
    .dot.tone-warning {
      border-color: var(--warning);
      color: var(--text);
    }
    .dot.tone-error {
      border-color: var(--error);
      color: var(--error);
    }
    .dot.tone-neutral {
      border-color: var(--border);
      color: var(--muted);
    }
    .what {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .title {
      font-weight: 600;
    }
    .detail {
      color: var(--muted);
      font-size: 0.875rem;
      overflow-wrap: anywhere;
    }
    .empty {
      color: var(--muted);
    }
    .more {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2) var(--space-4);
      margin-top: var(--space-2);
    }
    .link {
      font: inherit;
      font-size: var(--text-sm);
      background: none;
      border: 0;
      padding: var(--space-1) 0;
      min-height: 1.5rem;
      color: var(--link);
      text-decoration: underline;
      cursor: pointer;
    }
    /* The rail variant: one column, a connecting line, the time under the title. */
    :host(.compact) .events::before {
      content: '';
      position: absolute;
      left: 0.7rem;
      top: 0.75rem;
      bottom: 0.75rem;
      border-left: 2px solid var(--border);
    }
    /* Unified pass: in the rail the date comes first (as in the DOM), over the title and the
       detail (who and what kind), so the list scans by time. */
    :host(.compact) .event {
      grid-template-columns: 1.5rem minmax(0, 1fr);
      grid-template-areas:
        'dot when'
        'dot what';
      gap: 0 var(--space-2);
      padding: var(--space-1) 0 var(--space-2);
      border-top: 0;
    }
    :host(.compact) .dot {
      grid-area: dot;
    }
    :host(.compact) .what {
      grid-area: what;
    }
    :host(.compact) .dot {
      width: 1.5rem;
      height: 1.5rem;
    }
    :host(.compact) .when {
      grid-area: when;
      padding: 0.1rem 0 0;
      font-size: var(--text-xs);
      font-weight: 600;
      line-height: var(--leading-tight);
    }
    :host(.compact) .title {
      font-size: var(--text-sm);
    }
    :host(.compact) .detail {
      font-size: var(--text-xs);
    }
    @media (max-width: 640px) {
      .event {
        grid-template-columns: 2rem minmax(0, 1fr);
      }
      .when {
        grid-column: 2;
        order: 3;
      }
    }
  `,
})
export class TimelineComponent {
  readonly entries = input.required<readonly TimelineEntry[]>();
  /** Increment 192: the accessible name of the event list (and of its filter group). */
  readonly label = input<string>('Timeline');
  protected readonly lower = inlineCase;
  readonly compact = input(false, { transform: booleanAttribute });
  readonly filterable = input(true, { transform: booleanAttribute });
  /** The newest events shown before "Show N earlier"; 0 shows every event. */
  readonly limit = input<number>(0);
  /** Text of a button that asks the page to open its full history; empty for no button. */
  readonly historyLabel = input<string>('');
  readonly fullHistory = output<void>();
  protected readonly expanded = signal(false);
  protected readonly filter = signal('All');
  protected readonly categories = computed(() => ['All', ...new Set(this.entries().map((e) => e.category))]);
  protected readonly shown = computed(() => {
    const f = this.filter();
    const list = f === 'All' ? this.entries() : this.entries().filter((e) => e.category === f);
    return [...list].sort((a, b) => b.at.localeCompare(a.at));
  });
  protected readonly visible = computed(() =>
    this.limit() > 0 && !this.expanded() ? this.shown().slice(0, this.limit()) : this.shown(),
  );
  protected readonly hidden = computed(() => this.shown().length - this.visible().length);
  protected when(at: string): string {
    // Increment 244: a calendar date (YYYY-MM-DD, e.g. a hearing or placement date) has no time.
    if (/^\d{4}-\d{2}-\d{2}$/.test(at)) return shortDate(at);
    return shortDateTime(at);
  }
}
