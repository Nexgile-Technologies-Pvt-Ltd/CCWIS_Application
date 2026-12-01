import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { RouterLink, Router, type UrlTree } from '@angular/router';
import { IconComponent, kitTone, type KitTone, pageWindow } from '@ccwis/design/angular';
import type { ApprovalRow } from '../../core/api/queue-types';
import { type ApprovalSort, type ApprovalSortKey, nextSort, sortApprovals, tableRow } from './approval-table';

/** A decision button chosen in the table: the row's id and which decision. */
export interface ApprovalTableAction {
  readonly row: string;
  readonly action: 'decide' | 'return';
}

const HEADERS: readonly { key: ApprovalSortKey; label: string }[] = [
  { key: 'case', label: 'ID / Case' },
  { key: 'type', label: 'Type' },
  { key: 'by', label: 'Submitted by' },
  { key: 'submitted', label: 'Submitted date & time' },
  { key: 'due', label: 'Due date' },
  { key: 'status', label: 'Status' },
];

/**
 * Mockups 2026-11-06 (Approval Queue): the queue as a table, as the mockup draws it: sortable
 * headers, the due pill, the status pill, the decision button and a "More actions" menu holding
 * Return or Reject, then rows per page and numbered pages. Built here for now; the row menu and the
 * numbered pager belong in `ds-data-grid` once the record branch is stacked. The rows arrive
 * already filtered (tab, assignee, search, tiles, kind) in the queue's order (earliest due first).
 */
@Component({
  selector: 'ccwis-approval-table',
  imports: [IconComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:click)': 'openMenu.set(null)' },
  templateUrl: './approval-table.component.html',
  styleUrl: './approval-table.component.css',
})
export class ApprovalTableComponent {
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly routes = new Map<string, UrlTree>();
  readonly rows = input.required<readonly ApprovalRow[]>();
  readonly caption = input('Pending approvals');
  readonly empty = input('Nothing is waiting for a decision.');
  readonly now = input(Date.now());
  readonly acted = output<ApprovalTableAction>();

  protected readonly headers = HEADERS;
  protected readonly sizes = [10, 25, 50, 100];
  protected readonly sort = signal<ApprovalSort | null>(null);
  protected readonly size = signal(10);
  protected readonly page = signal(1);
  protected readonly openMenu = signal<string | null>(null);

  constructor() {
    // New rows (a filter, a decision) start again at the first page.
    effect(() => {
      this.rows();
      this.page.set(1);
    });
  }

  protected readonly window = computed(() => pageWindow(this.rows().length, this.size(), this.page()));
  protected readonly pageList = computed(() => Array.from({ length: this.window().pages }, (_, i) => i + 1));
  protected readonly view = computed(() => {
    const w = this.window();
    const now = this.now();
    return sortApprovals(this.rows(), this.sort())
      .slice(w.from ? w.from - 1 : 0, w.to)
      .map((a) => tableRow(a, now));
  });

  protected pill(tone: KitTone): string {
    const t = kitTone(tone);
    return t === 'neutral' ? 'ds-pill' : `ds-pill tone-${t}`;
  }
  protected route(url: string): UrlTree {
    let tree = this.routes.get(url);
    if (!tree) this.routes.set(url, (tree = this.router.parseUrl(url)));
    return tree;
  }
  protected sortBy(key: ApprovalSortKey): void {
    this.sort.set(nextSort(this.sort(), key));
    this.page.set(1);
  }
  protected onSortSelect(event: Event): void {
    const [key, dir] = (event.target as HTMLSelectElement).value.split(':');
    this.sort.set(key ? { key: key as ApprovalSortKey, dir: dir === '-1' ? -1 : 1 } : null);
    this.page.set(1);
  }
  protected ariaSort(key: ApprovalSortKey): string {
    const s = this.sort();
    return s?.key !== key ? 'none' : s.dir === 1 ? 'ascending' : 'descending';
  }
  protected onSize(event: Event): void {
    this.size.set(Number((event.target as HTMLSelectElement).value));
    this.page.set(1);
  }
  protected goTo(p: number): void {
    this.page.set(Math.min(Math.max(1, p), this.window().pages));
  }
  protected toggleMenu(key: string, event: Event): void {
    event.stopPropagation();
    const open = this.openMenu() === key ? null : key;
    this.openMenu.set(open);
    if (open)
      setTimeout(() =>
        this.host.nativeElement.querySelector<HTMLElement>(`#ap-menu-${CSS.escape(key)} button`)?.focus(),
      );
  }
  protected menuKey(event: KeyboardEvent, key: string): void {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    this.openMenu.set(null);
    this.host.nativeElement.querySelector<HTMLElement>(`#ap-more-${CSS.escape(key)}`)?.focus();
  }
  protected act(row: string, action: ApprovalTableAction['action']): void {
    this.openMenu.set(null);
    this.acted.emit({ row, action });
  }
  /** Back to the queue's order, the first page and the default page size (the page's Reset). */
  reset(): void {
    this.sort.set(null);
    this.size.set(10);
    this.page.set(1);
    this.openMenu.set(null);
  }
}
