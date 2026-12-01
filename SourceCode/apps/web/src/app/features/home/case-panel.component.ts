import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  DataGridComponent,
  type GridColumn,
  type GridState,
  IconComponent,
  toCsv,
} from '@ccwis/design/angular';

/**
 * Increment 157 (CJAMS dashboard panels "My Service Case", "My IR Cases", "My AR Cases", video 1
 * f0003 and f0076): the panel title with "Total Case", a "Search Case #" box with the magnifier and
 * Reset, the Open / Closed (or In Progress / Closed) choice, EXPORT ALL and the grid with its pager.
 * The total counts the cases in the chosen view; EXPORT ALL saves every case in it as CSV.
 *
 * Mockups 2026-11-06 ("Assigned Case Lists"): the panel is one tab of the worker's case lists, so
 * it has no card of its own; its heading (with the total) is for assistive technology, the tab
 * names it on screen. One bar holds the search, the view choice with Reset and Export all.
 */
@Component({
  selector: 'ccwis-case-panel',
  imports: [FormsModule, DataGridComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="panel" [attr.aria-labelledby]="key() + '-h'">
      <h3 class="sr-only" [id]="key() + '-h'">
        {{ title() }} <span>Total Case: {{ shown().length }}</span>
      </h3>
      <div class="bar">
        <form class="search" role="search" [attr.aria-label]="title()" (ngSubmit)="applied.set(term.trim())">
          <label class="sr-only" [for]="key() + '-q'">Search Case #</label>
          <span class="box">
            <input
              [id]="key() + '-q'"
              name="q"
              type="search"
              autocomplete="off"
              placeholder="Search Case #"
              [(ngModel)]="term"
            />
            <button type="submit" class="icon-btn" [attr.aria-label]="'Search ' + title()">
              <ds-icon name="search" [size]="18" />
            </button>
          </span>
        </form>
        <span class="right">
          <fieldset class="view">
            <legend class="sr-only">Show {{ openLabel() }} or Closed cases</legend>
            <label
              ><input type="radio" [name]="key() + '-v'" [checked]="!closed()" (change)="closed.set(false)" />
              {{ openLabel() }}</label
            >
            <label
              ><input type="radio" [name]="key() + '-v'" [checked]="closed()" (change)="closed.set(true)" />
              Closed</label
            >
          </fieldset>
          <button type="button" class="link-btn" (click)="reset()">Reset</button>
          <button type="button" class="ds-btn small" (click)="exportAll()" [disabled]="!shown().length">
            <ds-icon name="file_download" [size]="18" /> Export all<span class="sr-only"> {{ title() }}</span>
          </button>
        </span>
      </div>
      <ds-data-grid
        [caption]="title()"
        [columns]="columns()"
        [rows]="shown()"
        [state]="state()"
        [searchable]="false"
        [filterable]="false"
        [initialPageSize]="10"
        [emptyMessage]="closed() ? 'No closed cases.' : 'No ' + openLabel().toLowerCase() + ' cases.'"
      />
    </section>
  `,
  styles: `
    :host {
      display: block;
    }
    .bar {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: var(--space-3);
      margin-bottom: var(--space-3);
    }
    .box {
      display: inline-flex;
      align-items: center;
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      background: var(--surface);
    }
    .box:focus-within {
      outline: 0.2rem solid var(--focus);
      outline-offset: 1px;
    }
    .box input {
      font: inherit;
      border: 0;
      outline: 0;
      background: transparent;
      color: var(--text);
      padding: var(--space-2) var(--space-3);
      width: 16rem;
      max-width: 55vw;
    }
    .right {
      display: inline-flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-3);
    }
    .icon-btn,
    .link-btn {
      font: inherit;
      background: none;
      border: 0;
      color: var(--link, var(--primary));
      cursor: pointer;
      min-height: var(--target-min);
      padding: 0 var(--space-2);
    }
    .link-btn {
      font-weight: 700;
      text-decoration: underline;
    }
    .view {
      display: flex;
      gap: var(--space-3);
      border: 0;
      margin: 0;
      padding: 0;
      font-size: var(--text-sm);
    }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
  `,
})
export class CasePanelComponent<T> {
  /** A short id for the panel's element ids, e.g. "svc". */
  readonly key = input.required<string>();
  readonly title = input.required<string>();
  /** "Open" for service cases, "In Progress" for IR and AR cases (as CJAMS labels them). */
  readonly openLabel = input('Open');
  readonly columns = input.required<readonly GridColumn<T>[]>();
  readonly rows = input<readonly T[]>([]);
  readonly state = input<GridState>('ready');
  readonly isClosed = input.required<(row: T) => boolean>();
  /** The case number "Search Case #" matches (contains, any case). */
  readonly numberOf = input.required<(row: T) => string>();

  protected term = '';
  protected readonly applied = signal('');
  protected readonly closed = signal(false);
  protected readonly shown = computed(() => {
    const q = this.applied().toLowerCase();
    const closedFn = this.isClosed();
    return this.rows().filter(
      (r) => closedFn(r) === this.closed() && (!q || this.numberOf()(r).toLowerCase().includes(q)),
    );
  });

  protected reset(): void {
    this.term = '';
    this.applied.set('');
  }

  protected exportAll(): void {
    const csv = toCsv(this.shown(), this.columns());
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${this.title()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')}-${this.closed() ? 'closed' : 'open'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }
}
