import {
  afterNextRender,
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
import { IconComponent } from './icon.component';
import { LayoutState } from './layout-state';
import {
  marksText,
  menuProgress,
  sectionRequired,
  sectionState,
  sectionStateText,
  type SectionMenuGroup,
  type SectionMenuItem,
} from './section-menu';

let next = 0;

/** A row of the rendered menu: a group heading or an item with its step number. */
type Row =
  | { readonly kind: 'group'; readonly key: string; readonly label: string; readonly first: boolean }
  | { readonly kind: 'item'; readonly key: string; readonly item: SectionMenuItem; readonly n: number };

/**
 * Increment 200 (product owner's standing rules, 2026-11-04): the one section menu of every record
 * page, for the `[sectionMenu]` slot of `ds-record-layout`. It replaces the intake tabs and the
 * section links of earlier increments.
 *
 * - Vertical by default (the user's page-menu orientation setting), with small group headings;
 *   `horizontal` shows the sections as tabs above the content, without the headings.
 * - Every item has an icon (`SectionMenuItem.icon` is required) and optional status marks (done
 *   tick, missing-required mark, overdue dot, count). Marks are drawn hidden from assistive
 *   technology and given to it as the item's description, so a section's accessible name is its
 *   label alone.
 * - `mode="tabs"`: WAI-ARIA tabs (arrow keys, Home and End, one tab stop), `aria-selected` on the
 *   current section. `mode="links"`: buttons that move to a section heading on a long page, with
 *   `aria-current` on the last one chosen.
 * - Exactly one active item: a left accent bar (bottom bar when horizontal), bold and tinted. Hover
 *   and focus are weaker (a neutral fill, the focus ring).
 * - `numbered`: the intake's steps show their number; with `keepGroups` the group headings stay.
 * - Collapsed (the record layout's "Collapse section menu", from 64rem): icons and marks only; the
 *   name shows as a tooltip on hover or keyboard focus, which Escape dismisses.
 * - `more` (PO 2026-11-11, second-level menus): a horizontal menu keeps one row; the sections that
 *   do not fit move into a "More" list beside the tabs (the current one always stays in the row).
 *   Arrow keys still go through every section; choosing one from "More" selects it.
 */
@Component({
  selector: 'ds-section-menu',
  imports: [IconComponent, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'quiet.set(true); moreOpen.set(false)',
    '(document:click)': 'closeMore($event)',
    '[class.card]': 'vertical() && !collapsed()',
  },
  templateUrl: './section-menu.component.html',
  styleUrls: ['./section-menu.component.css', './section-menu.tabs.css'],
})
export class SectionMenuComponent {
  /** The menu's accessible name, e.g. "Record sections". */
  readonly label = input.required<string>();
  readonly groups = input.required<readonly SectionMenuGroup[]>();
  readonly mode = input<'tabs' | 'links'>('tabs');
  /** Tabs: the current section's id. */
  readonly current = input<string>('');
  /** Tabs: the prefix of each tab's element id (the panel's `aria-labelledby` names it). */
  readonly idPrefix = input<string>('stab-');
  /** Tabs: the id of the tab panel. */
  readonly panel = input<string>('');
  readonly orientation = input<'vertical' | 'horizontal'>('vertical');
  /** Numbered steps (the intake): each item shows its position. */
  readonly numbered = input<boolean>(false);
  /**
   * Increment 253 (look kit append): numbered steps keep their group headings (a grouped record
   * menu, e.g. the CPS case, numbered as on the intake record). Off by default: numbered steps
   * are one ungrouped list, as before.
   */
  readonly keepGroups = input<boolean>(false);
  /** 2026-11-06 (record mockup): a visible title over the vertical menu ("Case sections"); none by default. */
  readonly heading = input<string>('');
  /** PO 2026-11-11: one row of tabs with a "More" list for the rest (horizontal only). */
  readonly more = input(false, { transform: booleanAttribute });
  /** The section chosen (tabs: to select; links: after moving to it). */
  readonly selected = output<string>();
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** The sections moved into "More" (none unless `more` and they do not fit). */
  protected readonly overflow = signal<readonly string[]>([]);
  protected readonly moreOpen = signal(false);
  private readonly widths = new Map<string, number>();

  private readonly layout = inject(LayoutState);
  private readonly document = inject(DOCUMENT);
  protected readonly uid = `ds-smenu-${++next}`;
  protected readonly vertical = computed(() => this.orientation() === 'vertical');
  protected readonly collapsed = computed(() => this.vertical() && this.layout.menuCollapsed());
  /** Escape hides the tooltip until the pointer or focus moves again. */
  protected readonly quiet = signal(false);
  /** Links: the section last moved to (the first until one is chosen). */
  private readonly chosen = signal('');
  protected readonly text = marksText;
  protected readonly state = sectionState;
  protected readonly stateText = sectionStateText;
  protected readonly required = sectionRequired;

  protected readonly items = computed(() => this.groups().flatMap((g) => g.items));
  /** UI refresh 2026-11: "3 of 9 complete · 2 required left", on a vertical menu with two or more tracked sections. */
  protected readonly progress = computed(() => {
    if (!this.vertical() || this.collapsed()) return null;
    const p = menuProgress(this.items());
    return p.total >= 2 ? p : null;
  });
  /** Group headings show on a vertical menu; a horizontal menu is one row of tabs. */
  protected readonly rows = computed<Row[]>(() => {
    const rows: Row[] = [];
    let n = 0;
    this.groups().forEach((g, gi) => {
      if (g.label && this.vertical() && (!this.numbered() || this.keepGroups()))
        rows.push({ kind: 'group', key: `g${gi}`, label: g.label, first: gi === 0 });
      for (const item of g.items) rows.push({ kind: 'item', key: item.id, item, n: ++n });
    });
    return rows;
  });
  protected readonly moreOn = computed(() => this.more() && !this.vertical());
  protected readonly overflowItems = computed(() => {
    const ids = new Set(this.overflow());
    return this.items().filter((i) => ids.has(i.id));
  });
  /** The one active item. */
  protected readonly active = computed(() => {
    if (this.mode() === 'tabs') return this.current();
    const ids = this.items().map((i) => i.id);
    return ids.includes(this.chosen()) ? this.chosen() : (ids[0] ?? '');
  });

  constructor() {
    // A vertical menu supports the collapsed form; the record layout then offers the toggle.
    effect((onCleanup) => {
      if (!this.vertical()) return;
      onCleanup(this.layout.registerCollapsibleMenu());
    });
    // "More": refit when the sections, the current one or the setting change.
    effect(() => {
      this.items();
      this.active();
      this.moreOn();
      queueMicrotask(() => requestAnimationFrame(() => this.fit()));
    });
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      if (typeof ResizeObserver === 'undefined') return;
      const ro = new ResizeObserver(() => this.fit());
      ro.observe(this.host.nativeElement);
      destroy.onDestroy(() => ro.disconnect());
    });
  }

  protected isOver(id: string): boolean {
    return this.overflow().includes(id);
  }

  /** Keeps as many sections in the row as fit (the current one always), the rest in "More". */
  private fit(): void {
    if (!this.moreOn()) {
      if (this.overflow().length) this.overflow.set([]);
      return;
    }
    const bar = this.host.nativeElement.querySelector<HTMLElement>('.hbar');
    const menu = bar?.querySelector<HTMLElement>('.menu');
    if (!bar || !menu) return;
    for (const el of Array.from(menu.querySelectorAll<HTMLElement>('[data-id]')))
      if (el.offsetWidth) this.widths.set(el.dataset['id'] ?? '', el.offsetWidth);
    const ids = this.items().map((i) => i.id);
    if (ids.some((id) => !this.widths.has(id))) {
      // Not measured yet: show every section once, then fit.
      if (this.overflow().length) {
        this.overflow.set([]);
        requestAnimationFrame(() => this.fit());
      }
      return;
    }
    const gap = 4;
    const w = (id: string): number => (this.widths.get(id) ?? 0) + gap;
    const total = ids.reduce((s, id) => s + w(id), 0);
    if (total <= bar.clientWidth) {
      if (this.overflow().length) this.overflow.set([]);
      return;
    }
    const room = bar.clientWidth - 112;
    const keep: string[] = [];
    let used = 0;
    for (const id of ids) {
      if (used + w(id) > room) break;
      keep.push(id);
      used += w(id);
    }
    const current = this.active();
    if (current && !keep.includes(current)) {
      while (keep.length && used + w(current) > room) used -= w(keep.pop() ?? '');
      keep.push(current);
    }
    const over = ids.filter((id) => !keep.includes(id));
    if (over.join() !== this.overflow().join()) this.overflow.set(over);
  }

  protected toggleMore(): void {
    this.moreOpen.update((o) => !o);
  }

  protected closeMore(e: Event): void {
    if (this.moreOpen() && !this.host.nativeElement.querySelector('.more')?.contains(e.target as Node))
      this.moreOpen.set(false);
  }

  /** A section chosen from "More": select it (it then takes a place in the row) and focus it. */
  protected pickMore(id: string): void {
    this.moreOpen.set(false);
    this.choose(id);
    // Links move focus to the section itself; only tabs take it back to the (now visible) tab.
    if (this.mode() === 'links') return;
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        this.host.nativeElement.querySelector<HTMLElement>(`.menu [data-id="${CSS.escape(id)}"]`)?.focus(),
      ),
    );
  }

  protected descId(item: SectionMenuItem): string | null {
    return marksText(item.marks) ? `${this.uid}-d-${item.id}` : null;
  }

  protected choose(id: string): void {
    if (this.mode() === 'links') {
      this.chosen.set(id);
      const el = this.document.getElementById(id);
      el?.scrollIntoView({ block: 'start' });
      el?.setAttribute('tabindex', '-1');
      el?.focus();
    }
    this.selected.emit(id);
  }

  /** WAI-ARIA tabs: arrows move and select, Home and End go to the ends. */
  protected onKey(e: KeyboardEvent): void {
    if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const items = this.items();
    const i = items.findIndex((t) => t.id === this.current());
    const forward = e.key === 'ArrowRight' || e.key === 'ArrowDown';
    const n =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? items.length - 1
          : (i + (forward ? 1 : -1) + items.length) % items.length;
    const id = items[n]!.id;
    this.selected.emit(id);
    queueMicrotask(() => this.document.getElementById(this.idPrefix() + id)?.focus());
  }
}
