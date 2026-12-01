import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconComponent } from './icon.component';
import type { Tone } from './status-chip.component';

export interface QueueEntry {
  readonly id: string;
  readonly title: string;
  readonly detail: string;
  readonly badge: string;
  readonly tone: Tone;
  readonly icon: string;
  readonly actionLabel: string;
  readonly link: string;
}

export interface QueueSection {
  readonly key: string;
  readonly label: string;
  readonly entries: readonly QueueEntry[];
}

/**
 * "Next up" (prototype redesign workspace): one queue grouped Overdue, Today, New and Done, with
 * the next action on each row (engineering-standard §5a "Shared KPI and dashboard"). Increment 84
 * (product owner, 2026-10-16): group buttons with counts choose what to show, and the queue is
 * paged like every grid (10, 25, 50 or 100 per page) so the workspace stays short.
 */
@Component({
  selector: 'ds-queue-list',
  imports: [RouterLink, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!isEmpty()) {
      <div class="groups" role="group" aria-label="Show in Next up">
        <button type="button" class="chip" [attr.aria-pressed]="chosen() === null" (click)="choose(null)">
          All <span class="n">{{ total() }}</span>
        </button>
        @for (section of sections(); track section.key) {
          @if (section.entries.length) {
            <button
              type="button"
              class="chip"
              [attr.aria-pressed]="chosen() === section.key"
              (click)="choose(section.key)"
            >
              {{ section.label }} <span class="n">{{ section.entries.length }}</span>
            </button>
          }
        }
      </div>
    }
    @for (block of blocks(); track block.key) {
      <h3 class="group">
        {{ block.label }} <span class="count">{{ block.count }}</span>
      </h3>
      <ul class="rows">
        @for (e of block.entries; track e.id) {
          <li class="row">
            <span class="mark" [class]="'mark tone-' + e.tone"><ds-icon [name]="e.icon" [size]="16" /></span>
            <div class="text">
              <span class="title">{{ e.title }}</span>
              @if (e.detail) {
                <span class="detail">{{ e.detail }}</span>
              }
            </div>
            <span class="badge" [class]="'badge tone-' + e.tone">{{ e.badge }}</span>
            <a class="ds-btn small primary" [routerLink]="e.link" (click)="opened.emit(e)"
              >{{ e.actionLabel }}<span class="sr-only">: {{ e.title }}</span></a
            >
          </li>
        }
      </ul>
    }
    @if (flat().length > sizes[0]) {
      <nav class="pager" aria-label="Pages of Next up">
        <label>
          Rows per page
          <select [value]="size()" (change)="onSize($event)">
            @for (n of sizes; track n) {
              <option [value]="n" [selected]="n === size()">{{ n }}</option>
            }
          </select>
        </label>
        <span class="where">Showing {{ start() + 1 }}–{{ end() }} of {{ flat().length }}</span>
        <span class="buttons">
          <button type="button" [disabled]="page() === 1" (click)="go(1)" aria-label="First page">«</button>
          <button type="button" [disabled]="page() === 1" (click)="go(page() - 1)" aria-label="Previous page">
            ‹
          </button>
          <span aria-current="page">Page {{ page() }} of {{ pages() }}</span>
          <button
            type="button"
            [disabled]="page() === pages()"
            (click)="go(page() + 1)"
            aria-label="Next page"
          >
            ›
          </button>
          <button type="button" [disabled]="page() === pages()" (click)="go(pages())" aria-label="Last page">
            »
          </button>
        </span>
      </nav>
    }
    @if (isEmpty()) {
      <p class="empty">{{ emptyMessage() }}</p>
    }
  `,
  styles: `
    .groups {
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
      margin: 0.25rem 0 0.5rem;
    }
    .chip,
    .pager select,
    .buttons button {
      font: inherit;
      font-size: 0.875rem;
      padding: 0.3rem 0.65rem;
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--bg);
      color: var(--text);
      cursor: pointer;
    }
    .chip {
      border-radius: 999px;
    }
    .chip[aria-pressed='true'] {
      background: var(--primary);
      border-color: var(--primary);
      color: var(--bg);
    }
    .chip .n {
      margin-left: 0.25rem;
      padding: 0 0.35rem;
      border-radius: 999px;
      background: var(--bg-alt);
      color: var(--text);
      font-weight: 700;
    }
    .pager {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem 1rem;
      align-items: center;
      justify-content: space-between;
      padding: 0.75rem 0 0.25rem;
      border-top: 1px solid var(--border);
      margin-top: 0.5rem;
    }
    .where {
      color: var(--muted);
      font-size: 0.875rem;
    }
    .buttons {
      display: inline-flex;
      gap: 0.35rem;
      align-items: center;
    }
    .buttons button:disabled {
      opacity: 0.45;
      cursor: default;
    }
    .group {
      font-size: 0.75rem;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--muted);
      margin: 0.9rem 0 0.35rem;
      display: flex;
      gap: 0.5rem;
      align-items: center;
    }
    .count {
      background: var(--bg-alt);
      border-radius: 999px;
      padding: 0 0.5rem;
      color: var(--text);
    }
    .rows {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .row {
      display: grid;
      grid-template-columns: 2rem minmax(0, 1fr) auto auto;
      gap: var(--space-3);
      align-items: center;
      min-height: 3.75rem;
      padding: var(--space-3) var(--space-2);
      border-bottom: 1px solid var(--border);
      border-radius: var(--radius-md);
      transition: background-color 0.15s ease;
    }
    .row:hover {
      background: var(--surface-raised);
    }
    .row:last-child {
      border-bottom: 0;
    }
    .mark {
      width: 1.9rem;
      height: 1.9rem;
      border-radius: var(--radius-md);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background: var(--bg-alt);
      color: var(--info);
    }
    .mark.tone-error {
      color: var(--error);
    }
    .mark.tone-warning {
      color: var(--text);
    }
    .mark.tone-success {
      color: var(--success);
    }
    .text {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .title {
      font-weight: 600;
    }
    .detail {
      font-size: var(--text-xs);
      line-height: var(--leading-normal);
      color: var(--muted);
      overflow-wrap: anywhere;
    }
    .badge {
      font-size: 0.8rem;
      font-weight: 700;
      border-radius: 999px;
      padding: 0.1rem 0.6rem;
      border: 1px solid var(--border);
      background: var(--bg-alt);
      color: var(--text);
      white-space: nowrap;
    }
    .badge.tone-error {
      border-color: var(--error);
    }
    .badge.tone-warning {
      border-color: var(--warning);
    }
    .badge.tone-success {
      border-color: var(--success);
    }
    .badge.tone-info {
      border-color: var(--info);
    }
    .empty {
      color: var(--muted);
    }
    .row a:focus-visible,
    .chip:focus-visible,
    .pager button:focus-visible {
      outline: 3px solid var(--focus);
      outline-offset: 2px;
    }
    @media (prefers-reduced-motion: reduce) {
      .row {
        transition: none;
      }
    }
    @media (max-width: 640px) {
      .row {
        grid-template-columns: 2rem minmax(0, 1fr);
      }
      .badge,
      .row .ds-btn {
        grid-column: 2;
        justify-self: start;
      }
    }
  `,
})
export class QueueListComponent {
  readonly sections = input.required<readonly QueueSection[]>();
  readonly emptyMessage = input<string>('Nothing waiting for you. New work appears here as it arrives.');
  readonly opened = output<QueueEntry>();
  protected readonly sizes = [10, 25, 50, 100] as const;
  protected readonly chosen = signal<string | null>(null);
  protected readonly size = signal(10);
  protected readonly page = signal(1);
  protected readonly total = computed(() => this.sections().reduce((n, s) => n + s.entries.length, 0));
  /** The entries shown, in group order, each with its group. */
  protected readonly flat = computed(() =>
    this.sections()
      .filter((s) => this.chosen() === null || s.key === this.chosen())
      .flatMap((s) => s.entries.map((e) => ({ e, s }))),
  );
  protected readonly pages = computed(() => Math.max(1, Math.ceil(this.flat().length / this.size())));
  protected readonly start = computed(() => (Math.min(this.page(), this.pages()) - 1) * this.size());
  protected readonly end = computed(() => Math.min(this.start() + this.size(), this.flat().length));
  /** The page's entries under their group headings (a group split across pages keeps its full count). */
  protected readonly blocks = computed(() => {
    const out: { key: string; label: string; count: number; entries: QueueEntry[] }[] = [];
    for (const { e, s } of this.flat().slice(this.start(), this.end())) {
      const last = out[out.length - 1];
      if (last?.key === s.key) last.entries.push(e);
      else out.push({ key: s.key, label: s.label, count: s.entries.length, entries: [e] });
    }
    return out;
  });

  protected choose(key: string | null): void {
    this.chosen.set(key);
    this.page.set(1);
  }
  protected onSize(event: Event): void {
    this.size.set(Number((event.target as HTMLSelectElement).value));
    this.page.set(1);
  }
  protected go(page: number): void {
    this.page.set(Math.min(Math.max(1, page), this.pages()));
  }

  protected isEmpty(): boolean {
    return this.sections().every((s) => s.entries.length === 0);
  }
}
