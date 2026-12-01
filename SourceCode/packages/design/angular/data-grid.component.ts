import { DOCUMENT } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { inlineCase } from './inline-case';
import { Router, RouterLink, type UrlTree } from '@angular/router';
import {
  activeFilterCount,
  GRID_PAGE_SIZES,
  type GridColumn,
  type GridState,
  highlight,
  noWrap,
  queryRows,
  readPrefs,
  slug,
  statusCounts,
  toCsv,
  writePrefs,
} from './grid-model';
import { IconComponent } from './icon.component';
import { LoaderComponent } from './loader.component';

export { GRID_PAGE_SIZES, type GridColumn, type GridState } from './grid-model';

/** Unified pass (U-GRID): numbers each grid, for the filter row's aria-controls. */
let gridIds = 0;

/**
 * The shared grid (engineering-standard §5a; increments 81–82). Every list in the application uses
 * it, so it behaves the same everywhere:
 * - a search box over every column, with matches highlighted, and a Reset button that clears the
 *   search, column filters, status, sort and page size;
 * - status buttons with counts (`status`), a filter per column and sortable headers ("Sort by" on
 *   small screens);
 * - pagination with 10, 25, 50 or 100 rows per page;
 * - "Columns" to show or hide columns, compact or comfortable rows, and CSV export where the screen
 *   allows it (`exportable`); page size, columns and row density are remembered per grid;
 * - a header that stays in view, and loading, empty and error states that say what to do next.
 * Unified pass (U-GRID): status buttons sit on their own row above the search; a page may place its
 * own filter controls beside the search (`<… toolbar>` content); the column filters sit behind a
 * "Filters" button (with a count, open whenever a filter has a value); sort arrows show the active
 * direction; a wide table shows an edge shadow where more columns are; phones show each row as a
 * two-column card with the record's key field first.
 * Rows are paged in the browser; lists that outgrow that move to server paging behind the same inputs.
 */
@Component({
  selector: 'ds-data-grid',
  imports: [RouterLink, LoaderComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './data-grid.component.html',
  styleUrls: ['./data-grid.component.css', './data-grid.refresh.css', './data-grid.unified.css'],
})
export class DataGridComponent<T> {
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);
  private readonly routes = new Map<string, UrlTree>();
  readonly caption = input.required<string>();
  protected readonly lower = inlineCase;
  readonly columns = input.required<readonly GridColumn<T>[]>();
  readonly rows = input<readonly T[]>([]);
  readonly state = input<GridState>('ready');
  readonly emptyMessage = input<string>('Nothing here yet.');
  readonly errorMessage = input<string>('This list could not be loaded. Try again, or contact support.');
  readonly searchable = input<boolean>(true);
  readonly filterable = input<boolean>(true);
  readonly pageSizes = input<readonly number[]>(GRID_PAGE_SIZES);
  readonly initialPageSize = input<number>(10);
  /** Increment 82: the status shown as buttons with counts above the grid. */
  readonly status = input<((row: T) => string) | null>(null);
  /** Increment 82: offer CSV export (the screen decides by permission). */
  readonly exportable = input<boolean>(false);
  /** Where the grid remembers its preferences; defaults to the caption. */
  readonly storageKey = input<string>('');

  protected readonly search = signal('');
  protected readonly filters = signal<Record<string, string>>({});
  protected readonly chosenStatus = signal<string | null>(null);
  protected readonly sort = signal<{ key: string; dir: 1 | -1 } | null>(null);
  protected readonly size = signal(10);
  protected readonly current = signal(1);
  protected readonly hidden = signal<readonly string[]>([]);
  protected readonly dense = signal(false);
  protected readonly columnsOpen = signal(false);
  /** Increment 199: the Columns panel opens to the right when it would leave the window on the left. */
  protected readonly panelStart = signal(false);
  private readonly columnsPanel = viewChild<ElementRef<HTMLElement>>('columnsPanel');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private loaded = '';
  /** Unified pass (U-GRID): the column-filter row, chosen by the user (remembered per grid). */
  protected readonly filtersOpen = signal(false);
  /** Unified pass (U-GRID): more columns to either side of a wide table (an edge shadow says so). */
  protected readonly moreStart = signal(false);
  protected readonly moreEnd = signal(false);
  /** Unified pass (U-GRID): a phone-width screen (the grid shows rows as cards). */
  protected readonly narrow = signal(false);
  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');
  protected readonly uid = `ds-grid-${++gridIds}`;

  constructor() {
    // Preferences load once per grid; new rows start again at the first page.
    effect(() => {
      const key = this.key();
      if (this.loaded === key) return;
      this.loaded = key;
      const prefs = readPrefs(this.storage(), key);
      this.size.set(prefs.size ?? this.initialPageSize());
      this.hidden.set(
        prefs.hidden ??
          this.columns()
            .filter((c) => c.hidden)
            .map((c) => c.key),
      );
      this.dense.set(prefs.dense ?? false);
      this.filtersOpen.set(prefs.filters ?? false);
    });
    this.watchOverflow();
    effect(() => {
      this.rows();
      this.current.set(1);
    });
  }

  private readonly key = computed(() => this.storageKey() || slug(this.caption()));
  protected toggleColumns(): void {
    this.panelStart.set(false);
    this.columnsOpen.set(!this.columnsOpen());
    if (!this.columnsOpen()) return;
    afterNextRender(
      () => {
        const box = this.columnsPanel()?.nativeElement.getBoundingClientRect();
        // Increment 224: open towards the end when the panel would pass the grid's own left edge
        // (beside a side navigation or a narrow card), not only the window's.
        const edge = Math.max(0, this.host.nativeElement.getBoundingClientRect().left);
        if (box && box.left < edge) this.panelStart.set(true);
      },
      { injector: this.injector },
    );
  }

  private storage(): Storage | undefined {
    try {
      return this.document.defaultView?.localStorage;
    } catch {
      return undefined;
    }
  }
  private remember(): void {
    writePrefs(this.storage(), this.key(), {
      size: this.size(),
      hidden: this.hidden(),
      dense: this.dense(),
      filters: this.filtersOpen(),
    });
  }

  /** Unified pass (U-GRID): watches the table's width so the edge shadows show where more columns are. */
  private watchOverflow(): void {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const el = this.scroller()?.nativeElement;
      if (!el) return;
      const measure = () => {
        const room = el.scrollWidth - el.clientWidth;
        const left = Math.abs(el.scrollLeft);
        this.moreStart.set(room > 1 && left > 1);
        this.moreEnd.set(room > 1 && left < room - 1);
        el.parentElement?.style.setProperty('--grid-scrollbar', `${el.offsetWidth - el.clientWidth}px`);
        el.parentElement?.style.setProperty('--grid-view', `${el.clientWidth}px`);
      };
      measure();
      el.addEventListener('scroll', measure, { passive: true });
      const view = this.document.defaultView;
      // Phones show each column filter with its column's name (the headers are hidden there).
      const phone = view?.matchMedia?.('(max-width: 640px)');
      const onPhone = () => this.narrow.set(Boolean(phone?.matches));
      onPhone();
      phone?.addEventListener?.('change', onPhone);
      const observer = view && 'ResizeObserver' in view ? new view.ResizeObserver(measure) : null;
      observer?.observe(el);
      const table = el.querySelector('table');
      if (table) observer?.observe(table);
      destroyRef.onDestroy(() => {
        el.removeEventListener('scroll', measure);
        phone?.removeEventListener?.('change', onPhone);
        observer?.disconnect();
      });
    });
  }

  protected readonly shown = computed(() => this.columns().filter((c) => !this.hidden().includes(c.key)));
  protected readonly visible = computed(() =>
    queryRows(
      this.rows(),
      this.columns(),
      { search: this.search(), filters: this.filters(), status: this.chosenStatus(), sort: this.sort() },
      this.status() ?? undefined,
    ),
  );
  protected readonly statuses = computed(() => {
    const of = this.status();
    return of ? statusCounts(this.rows(), of) : [];
  });
  protected readonly pages = computed(() => Math.max(1, Math.ceil(this.visible().length / this.size())));
  private readonly start = computed(() => (Math.min(this.current(), this.pages()) - 1) * this.size());
  protected readonly page = computed(() => this.visible().slice(this.start(), this.start() + this.size()));
  protected readonly narrowed = computed(
    () =>
      Boolean(this.search().trim()) ||
      Object.values(this.filters()).some((v) => v.trim()) ||
      this.chosenStatus() !== null,
  );
  /** Unified pass (U-GRID): the column filters with a value, and whether the filter row shows. */
  protected readonly activeFilters = computed(() => activeFilterCount(this.filters()));
  protected readonly hasFilterInputs = computed(
    () => this.filterable() && this.shown().some((c) => c.filterable !== false && !c.action),
  );
  protected readonly filtersShown = computed(
    () => !this.searchable() || this.filtersOpen() || this.activeFilters() > 0,
  );
  protected readonly filteredOut = computed(() => this.rows().length > 0 && this.visible().length === 0);
  protected readonly countLabel = computed(() => {
    const all = this.rows().length;
    const n = this.visible().length;
    return n === all ? `${all} ${all === 1 ? 'record' : 'records'}` : `${n} of ${all} records`;
  });
  protected readonly rangeLabel = computed(() => {
    const n = this.visible().length;
    return `Showing ${this.start() + 1}–${Math.min(this.start() + this.size(), n)} of ${n}`;
  });
  protected readonly parts = (text: string) => highlight(text, this.search());
  /** Increment 202: a link with a query (`?assessment=<id>`) as one URL tree, kept per URL. */
  protected route(url: string): UrlTree {
    let tree = this.routes.get(url);
    if (!tree) this.routes.set(url, (tree = this.router.parseUrl(url)));
    return tree;
  }

  protected onSearch(event: Event): void {
    this.search.set((event.target as HTMLInputElement).value);
    this.current.set(1);
  }
  protected onFilter(key: string, event: Event): void {
    this.filters.update((f) => ({ ...f, [key]: (event.target as HTMLInputElement).value }));
    this.current.set(1);
  }
  protected pickStatus(label: string | null): void {
    this.chosenStatus.set(this.chosenStatus() === label ? null : label);
    this.current.set(1);
  }
  protected onSize(event: Event): void {
    this.size.set(Number((event.target as HTMLSelectElement).value));
    this.current.set(1);
    this.remember();
  }
  protected go(page: number): void {
    this.current.set(Math.min(Math.max(1, page), this.pages()));
  }
  protected sortBy(key: string): void {
    const s = this.sort();
    this.sort.set(s?.key !== key ? { key, dir: 1 } : s.dir === 1 ? { key, dir: -1 } : null);
  }
  /** Small screens hide the headers; this select sorts instead. */
  protected onSortSelect(event: Event): void {
    const [key, dir] = (event.target as HTMLSelectElement).value.split(':');
    this.sort.set(key ? { key, dir: dir === '-1' ? -1 : 1 } : null);
    this.current.set(1);
  }
  protected toggleColumn(key: string): void {
    const h = this.hidden();
    // At least one column stays visible.
    if (!h.includes(key) && this.shown().length === 1) return;
    this.hidden.set(h.includes(key) ? h.filter((k) => k !== key) : [...h, key]);
    this.remember();
  }
  /** Unified pass (U-GRID): the "Filters" button; the row stays open while a filter has a value. */
  protected toggleFilters(): void {
    this.filtersOpen.set(!this.filtersShown());
    this.remember();
  }
  protected cellNoWrap(col: GridColumn<T>): boolean {
    return noWrap(col, this.shown().indexOf(col));
  }
  protected toggleDense(): void {
    this.dense.update((d) => !d);
    this.remember();
  }
  /** Clears the search, filters, status, sort, page size and column choices. */
  protected reset(): void {
    this.search.set('');
    this.filters.set({});
    this.chosenStatus.set(null);
    this.sort.set(null);
    this.size.set(this.initialPageSize());
    this.hidden.set(
      this.columns()
        .filter((c) => c.hidden)
        .map((c) => c.key),
    );
    this.current.set(1);
    this.remember();
  }
  protected clearFilters(): void {
    this.search.set('');
    this.filters.set({});
    this.chosenStatus.set(null);
    this.current.set(1);
  }
  protected exportCsv(): void {
    const csv = toCsv(this.visible(), this.shown());
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = this.document.createElement('a');
    a.href = url;
    a.download = `${this.key()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }
  /** Unified pass (U-GRID): the sort arrow shows the active direction (aria-sort says it too). */
  protected sortIcon(key: string): string {
    const s = this.sort();
    return s?.key === key ? (s.dir === 1 ? 'arrow_upward' : 'arrow_downward') : 'unfold_more';
  }
  protected sortable(col: GridColumn<T>): boolean {
    return col.sortable !== false && !col.action;
  }
  protected ariaSort(col: GridColumn<T>): string | null {
    if (!this.sortable(col)) return null;
    const s = this.sort();
    if (s?.key !== col.key) return 'none';
    return s.dir === 1 ? 'ascending' : 'descending';
  }
}
