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
  signal,
  viewChild,
} from '@angular/core';
import { inlineCase } from './inline-case';
import { IconComponent } from './icon.component';
import { LayoutState } from './layout-state';
import { railOpen } from './layout-rules';

let next = 0;

/**
 * Increment 199: the RIGHT contextual rail of `ds-record-layout` and `ds-dashboard-grid`, with one
 * collapse/expand button (`aria-expanded`, `aria-controls`) so forms and tables keep their working
 * space (product owner's rules §4).
 *
 * - From 80rem (1280px) the rail is open unless the user collapsed it; that choice is remembered
 *   per user (`LayoutState`).
 * - From 64rem to 80rem the rail starts collapsed to a slim bar with the Show button; the user can
 *   open it for the page.
 * - Below 64rem the page is one column: the rail sits in the flow behind a full-width Show/Hide
 *   button (collapsed by default on tablets, open on phones, as before).
 *
 * 2026-11-06 (record mockup): `split` leaves the Show/Hide button to the parent (`ds-record-layout`
 * draws it in its toolbar row from `open`, `name`, `railId` and `toggle`); the host is
 * `display: contents` and the rail is the parent grid's `rail` area. Same names, same behaviour.
 *
 * Unified pass (D4): `sticky` (set by `ds-record-layout stickyRail`) keeps the split rail in view
 * from 64rem: it sticks to the top of the window, is at most one window tall and scrolls on its
 * own. Every panel stays in it, in the same order; nothing is collapsed. While more of the rail
 * lies above or below, an edge shade shows it (decorative; the panels' controls stay in the tab
 * order, and tabbing to one scrolls it into view). Below 64rem it is the stacked rail, as before.
 */
@Component({
  selector: 'ds-rail-panel',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.open]': 'open()',
    '[class.collapsed]': '!open()',
    '[class.split]': 'split()',
    '[class.sticky]': 'sticky()',
  },
  template: `
    @if (!split()) {
      <!-- PO 2026-11-11 (context mockup): open, the button heads the rail ("Case at a glance" with the
           collapse arrow), as on record pages; collapsed, the slim bar as before. Its name is unchanged. -->
      <button
        type="button"
        class="rail-toggle"
        [class.as-header]="open()"
        [attr.aria-expanded]="open()"
        [attr.aria-controls]="railId"
        [attr.aria-label]="open() ? name() : null"
        [attr.title]="open() ? null : name()"
        (click)="toggle()"
      >
        @if (open()) {
          <span class="rail-title">{{ label() }}</span>
          <ds-icon name="expand_less" [size]="20" />
        } @else {
          <ds-icon class="wide-icon" name="chevron_left" [size]="20" />
          <ds-icon class="narrow-icon" name="expand_more" [size]="20" />
          <span class="words">{{ name() }}</span>
        }
      </button>
    }
    <aside
      #rail
      class="rail"
      [class.more-above]="sticky() && moreAbove()"
      [class.more-below]="sticky() && moreBelow()"
      [id]="railId"
      [hidden]="!open()"
      [attr.aria-label]="label()"
      (scroll)="measure()"
    >
      <ng-content />
    </aside>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--density-gap);
      min-width: 0;
      width: var(--rail-w);
    }
    :host(.collapsed) {
      width: var(--target-min);
    }
    .rail {
      display: flex;
      flex-direction: column;
      gap: var(--density-gap);
      min-width: 0;
    }
    .rail[hidden] {
      display: none;
    }
    .rail-toggle {
      display: inline-flex;
      align-items: center;
      align-self: flex-end;
      gap: var(--space-1);
      font: inherit;
      font-size: var(--text-sm);
      font-weight: 700;
      min-height: var(--target-min);
      min-width: var(--target-min);
      padding: var(--space-1) var(--space-2);
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      background: var(--surface-sunken);
      color: var(--text);
      cursor: pointer;
    }
    .rail-toggle:hover {
      background: var(--primary-subtle);
    }
    .rail-toggle.as-header {
      align-self: stretch;
      justify-content: space-between;
      gap: var(--space-2);
      padding: var(--space-2) var(--space-3);
      font-size: var(--text-md);
      background: var(--surface);
      border-color: var(--line, var(--border));
      border-radius: var(--radius-card, var(--radius-md));
      box-shadow: var(--elev-card);
      text-align: left;
    }
    .rail-toggle.as-header:hover {
      background: var(--hover, var(--surface-sunken));
    }
    .rail-title {
      font-weight: 700;
    }
    .narrow-icon {
      display: none;
    }
    /* Collapsed beside the content: a slim bar holding the icon button; the words stay its name. */
    :host(.collapsed) .rail-toggle {
      justify-content: center;
      padding: 0;
    }
    :host(.collapsed) .words {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
    @media (max-width: 80rem) {
      :host(.open) {
        width: 16rem;
      }
    }
    /* Split: the parent grid places the rail; its button is the parent's. */
    :host(.split) {
      display: contents;
    }
    :host(.split) .rail {
      grid-area: rail;
      width: var(--rail-w);
    }
    @media (max-width: 80rem) {
      :host(.split) .rail {
        width: 16rem;
      }
    }
    /* Phase 2: on wide screens the record rail gets a little more room for its lists and checks. */
    @media (min-width: 100rem) {
      :host(.split) .rail {
        width: calc(var(--rail-w) + 2rem);
      }
    }
    /* Unified pass (D4): the sticky rail, one window tall and scrolling on its own from 64rem. The
       shades are sticky inside the scroll box: a shadow at the top while more lies above, a fade
       with an accent edge at the bottom while more lies below (decorative, no text). */
    @media (min-width: 64rem) {
      :host(.split.sticky) .rail {
        position: sticky;
        top: var(--space-4);
        max-height: calc(100dvh - 2 * var(--space-4));
        overflow-y: auto;
        overscroll-behavior: contain;
        scrollbar-width: thin;
        /* Room for the panels' focus rings and shadows inside the scroll box. */
        padding: 2px;
        margin: -2px;
        box-sizing: content-box;
      }
      :host(.split.sticky) .rail::before,
      :host(.split.sticky) .rail::after {
        content: '';
        position: sticky;
        z-index: 2;
        flex: none;
        display: block;
        pointer-events: none;
        opacity: 0;
      }
      :host(.split.sticky) .rail::before {
        top: -2px;
        height: 0.875rem;
        margin-bottom: calc(-0.875rem - var(--density-gap));
        background: linear-gradient(to bottom, color-mix(in srgb, var(--text) 16%, transparent), transparent);
      }
      :host(.split.sticky) .rail::after {
        bottom: -2px;
        height: 3rem;
        margin-top: calc(-3rem - var(--density-gap));
        background: linear-gradient(to bottom, transparent, var(--canvas, var(--bg)) 80%);
        border-bottom: 3px solid var(--primary);
        border-radius: 0 0 var(--radius-md) var(--radius-md);
      }
      :host(.split.sticky) .rail.more-above::before,
      :host(.split.sticky) .rail.more-below::after {
        opacity: 1;
      }
    }
    /* One column: a full-width Show/Hide button with the rail under it. */
    @media (max-width: 63.99rem) {
      :host,
      :host(.collapsed),
      :host(.open),
      :host(.split) .rail {
        width: 100%;
      }
      .rail-toggle,
      :host(.collapsed) .rail-toggle {
        align-self: stretch;
        justify-content: flex-start;
        padding: var(--space-2) var(--space-3);
        font-size: inherit;
      }
      :host(.collapsed) .words {
        position: static;
        width: auto;
        height: auto;
        clip: auto;
      }
      .wide-icon {
        display: none;
      }
      .narrow-icon {
        display: inline-flex;
      }
    }
  `,
})
export class RailPanelComponent {
  private readonly layout = inject(LayoutState);
  /** The accessible name of the rail landmark, e.g. "Case at a glance". */
  readonly label = input<string>('At a glance');
  /** 2026-11-06: the parent draws the button and places the rail (`ds-record-layout`). */
  readonly split = input(false, { transform: booleanAttribute });
  /** Unified pass (D4): the split rail sticks and scrolls on its own from 64rem (`stickyRail`). */
  readonly sticky = input(false, { transform: booleanAttribute });
  readonly railId = `ds-rail-${++next}`;
  /** A choice made at a narrow width; it lasts until the width class changes. */
  private readonly override = signal<boolean | null>(null);
  readonly open = computed(() =>
    railOpen({
      override: this.override(),
      wide: this.layout.wide(),
      phone: this.layout.phone(),
      pref: this.layout.railOpenPref(),
    }),
  );
  readonly name = computed(() => `${this.open() ? 'Hide' : 'Show'} ${inlineCase(this.label())}`);

  private readonly destroy = inject(DestroyRef);
  private readonly railEl = viewChild<ElementRef<HTMLElement>>('rail');
  /** The sticky rail has more above / below its visible part (draws the edge shades). */
  protected readonly moreAbove = signal(false);
  protected readonly moreBelow = signal(false);

  constructor() {
    effect(() => {
      this.layout.wide();
      this.layout.phone();
      this.override.set(null);
    });
    // The shades follow the rail's scroll position, its size and its panels' sizes.
    afterNextRender(() => {
      const el = this.railEl()?.nativeElement;
      if (!el || typeof ResizeObserver === 'undefined') return;
      const ro = new ResizeObserver(() => this.measure());
      const watch = (): void => {
        ro.observe(el);
        for (const child of Array.from(el.children)) ro.observe(child);
      };
      watch();
      const mo = new MutationObserver(() => watch());
      mo.observe(el, { childList: true });
      this.destroy.onDestroy(() => {
        ro.disconnect();
        mo.disconnect();
      });
    });
  }

  /** Updates the edge shades from the sticky rail's scroll position. */
  protected measure(): void {
    const el = this.railEl()?.nativeElement;
    if (!el || !this.sticky()) return;
    const scrolls = el.scrollHeight - el.clientHeight > 4;
    this.moreAbove.set(scrolls && el.scrollTop > 4);
    this.moreBelow.set(scrolls && el.scrollTop + el.clientHeight < el.scrollHeight - 4);
  }

  toggle(): void {
    const open = !this.open();
    if (this.layout.wide()) {
      this.override.set(null);
      this.layout.setRailOpen(open);
    } else {
      this.override.set(open);
    }
  }
}
