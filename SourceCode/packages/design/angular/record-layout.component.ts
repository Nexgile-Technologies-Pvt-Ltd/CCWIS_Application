import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { IconComponent } from './icon.component';
import { LayoutState } from './layout-state';
import { RailPanelComponent } from './rail-panel.component';

let next = 0;

/**
 * Record page layout (increment 192, docs/design/ux-redesign-2026-11.md "Record page anatomy";
 * product owner 2026-11-03: the widgets and timeline sit on the RIGHT). Below the record's summary
 * header (`ds-record-header`, placed by the page above this layout):
 *
 * - `[strip]`: an optional full-width strip (most pages put their KPIs at the top of the rail);
 * - `[sectionMenu]`: the page section menu, at the left edge of the centre area when `menu` is
 *   'vertical' (the default of the user's page-menu orientation setting) or above the content when
 *   'horizontal';
 * - the default slot: the main content, the section cards, in the middle;
 * - `[rail]`: the RIGHT rail, a complementary landmark with the activity timeline and the context
 *   widgets (at-a-glance KPIs, alerts and flags, due items, people with roles, assignments).
 *
 * Increment 199: the rail is a `ds-rail-panel` with a collapse/expand button (remembered per user on
 * wide screens, collapsed by default below 80rem). Below 64rem the page is one column and the rail
 * stacks under the summary header behind its Show/Hide button. While a record layout is shown the
 * app shell collapses its left navigation to icons (`LayoutState.recordPage`). A vertical section
 * menu that supports it (it registers with `LayoutState`) gets a Collapse/Expand section menu
 * button: collapsed, the column narrows to the menu's icons and marks (remembered per user).
 *
 * 2026-11-06 (record mockup approved by the product owner): both buttons sit together in a toolbar
 * row above the columns, so reading and keyboard order is the toolbar, menu, content, rail. The rail
 * panel is `split` (this layout draws its button and places it). The host carries `.ds-record`, the
 * record look (accent actions, quiet section bands; packages/design/styles/components.css). The
 * button names and the remembered choices are as before.
 *
 * A page may widen the vertical menu column with `--record-menu-w` (default 15.5rem) and, from 64rem
 * to 80rem, `--record-menu-w-md` (default 14.5rem).
 *
 * Unified pass (D4): `stickyRail` keeps a long rail in view beside a long section (see
 * `ds-rail-panel` `sticky`).
 */
@Component({
  selector: 'ds-record-layout',
  imports: [IconComponent, RailPanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ds-record' },
  template: `
    <div class="strip"><ng-content select="[strip]" /></div>
    <div
      class="frame"
      [class.vertical]="menu() === 'vertical'"
      [class.menu-collapsed]="collapsible() && layout.menuCollapsed()"
      [class.rail-below]="railBelow()"
      [class.rail-closed]="!rail().open()"
    >
      <div class="tools">
        @if (collapsible()) {
          <button
            type="button"
            class="tool menu-toggle"
            [attr.aria-expanded]="!layout.menuCollapsed()"
            [attr.aria-controls]="menuId"
            (click)="layout.setMenuCollapsed(!layout.menuCollapsed())"
          >
            <ds-icon name="menu" [size]="18" />
            <span>{{ layout.menuCollapsed() ? 'Expand section menu' : 'Collapse section menu' }}</span>
          </button>
        }
      </div>
      <!-- PO 2026-11-11 (context mockup): the rail's Show/Hide button sits on the right: open, it heads
           the rail column ("Person at a glance", with the collapse arrow) above the widgets and KPIs;
           closed, it stays at the right end of the toolbar row. One button, same name and behaviour. -->
      <button
        type="button"
        class="rail-toggle"
        [class.as-header]="rail().open()"
        [attr.aria-expanded]="rail().open()"
        [attr.aria-controls]="rail().railId"
        [attr.aria-label]="rail().name()"
        (click)="rail().toggle()"
      >
        @if (rail().open()) {
          <span class="rail-title">{{ railLabel() }}</span>
          <ds-icon name="expand_less" [size]="20" />
        } @else {
          <ds-icon name="chevron_left" [size]="18" />
          <span>{{ rail().name() }}</span>
        }
      </button>
      <div class="menu">
        <div [id]="menuId"><ng-content select="[sectionMenu]" /></div>
      </div>
      <div class="main"><ng-content /></div>
      <ds-rail-panel split [sticky]="stickyRail()" [label]="railLabel()"
        ><ng-content select="[rail]"
      /></ds-rail-panel>
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .strip:empty {
      display: none;
    }
    .strip {
      margin-bottom: var(--density-gap);
    }
    .frame {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      grid-template-areas:
        'tools railtool'
        'menu rail'
        'main rail';
      gap: var(--density-gap);
      align-items: start;
    }
    .frame.vertical {
      grid-template-columns: var(--record-menu-w, 15.5rem) minmax(0, 1fr) auto;
      grid-template-areas:
        'tools tools railtool'
        'menu main rail';
    }
    .frame.rail-closed {
      grid-template-columns: minmax(0, 1fr) auto;
      grid-template-areas: 'tools railtool' 'menu menu' 'main main';
    }
    .frame.vertical.rail-closed {
      grid-template-columns: var(--record-menu-w, 15.5rem) minmax(0, 1fr);
      grid-template-areas:
        'tools railtool'
        'menu main';
    }
    /* The toolbar row: the section menu and context panel buttons, as quiet links at the left. */
    .tools {
      grid-area: tools;
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-1) var(--space-4);
      margin-bottom: calc(var(--space-2) - var(--density-gap));
    }
    .tool {
      display: inline-flex;
      align-items: center;
      gap: var(--space-1);
      min-height: 2rem;
      padding: var(--space-1) var(--space-2);
      font: inherit;
      font-size: var(--text-sm);
      font-weight: 700;
      color: var(--link);
      background: none;
      border: 0;
      border-radius: var(--radius-md);
      cursor: pointer;
    }
    .tool:hover {
      background: var(--surface-sunken);
      text-decoration: underline;
    }
    /* The rail's button. Closed: a quiet link at the right end of the toolbar row. Open: the rail's
       header card above its widgets, the rail's name and the collapse arrow. */
    .rail-toggle {
      grid-area: railtool;
      justify-self: end;
      align-self: end;
      display: inline-flex;
      align-items: center;
      gap: var(--space-1);
      min-height: 2rem;
      padding: var(--space-1) var(--space-2);
      font: inherit;
      font-size: var(--text-sm);
      font-weight: 700;
      color: var(--link);
      background: none;
      border: 0;
      border-radius: var(--radius-md);
      cursor: pointer;
    }
    .rail-toggle:not(.as-header):hover {
      background: var(--surface-sunken);
      text-decoration: underline;
    }
    .rail-toggle.as-header {
      justify-self: stretch;
      justify-content: space-between;
      gap: var(--space-2);
      min-height: var(--target-min);
      padding: var(--space-2) var(--space-3);
      font-size: var(--text-md);
      color: var(--text);
      background: var(--surface);
      border: 1px solid var(--line, var(--border));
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
    .menu-toggle {
      display: none;
    }
    .menu {
      grid-area: menu;
      min-width: 0;
    }
    .menu:has(> div:empty) {
      display: none;
    }
    @media (min-width: 64rem) {
      .menu-toggle {
        display: inline-flex;
      }
      .frame.vertical.menu-collapsed {
        grid-template-columns: var(--menu-collapsed-w, 3.5rem) minmax(0, 1fr) auto;
      }
      .frame.vertical.menu-collapsed.rail-closed {
        grid-template-columns: var(--menu-collapsed-w, 3.5rem) minmax(0, 1fr);
      }
    }
    .main {
      grid-area: main;
      display: flex;
      flex-direction: column;
      gap: var(--density-gap);
      min-width: 0;
    }
    @media (min-width: 64rem) and (max-width: 80rem) {
      .frame.vertical:not(.menu-collapsed) {
        grid-template-columns: var(--record-menu-w-md, 14.5rem) minmax(0, 1fr) auto;
      }
      .frame.vertical.rail-closed:not(.menu-collapsed) {
        grid-template-columns: var(--record-menu-w-md, 14.5rem) minmax(0, 1fr);
      }
    }
    @media (max-width: 63.99rem) {
      .frame,
      .frame.vertical,
      .frame.rail-closed,
      .frame.vertical.rail-closed {
        grid-template-columns: minmax(0, 1fr);
        grid-template-areas: 'tools' 'railtool' 'rail' 'menu' 'main';
      }
      /* Increment 244 (mockups: on tablet the right rail drops below the content). */
      .frame.rail-below,
      .frame.vertical.rail-below {
        grid-template-areas: 'menu' 'main' 'tools' 'railtool' 'rail';
      }
      .tools {
        margin-bottom: 0;
      }
      /* Phase 2: on one column the content never widens the page. A wide table keeps its own
         scroll box; visually hidden text positioned inside one (its containing block is outside the
         box) no longer pushes the whole page sideways: the column is their containing block and
         clips them. The margin keeps focus rings visible. */
      .main {
        position: relative;
        overflow-x: clip;
        overflow-clip-margin: var(--space-1);
      }
      /* One column: the context panel button is full width with the rail under it, as before. */
      .rail-toggle,
      .rail-toggle.as-header {
        justify-self: stretch;
        justify-content: flex-start;
        box-shadow: none;
        width: 100%;
        min-height: var(--target-min);
        padding: var(--space-2) var(--space-3);
        font-size: inherit;
        color: var(--text);
        background: var(--surface-sunken);
        border: 1px solid var(--border);
      }
    }
  `,
})
export class RecordLayoutComponent {
  /** The accessible name of the right rail landmark, e.g. "Case at a glance". */
  readonly railLabel = input<string>('Record at a glance');
  /** The page-menu orientation setting (UiSettings.sectionMenu): 'vertical' puts the menu on the left. */
  readonly menu = input<'vertical' | 'horizontal'>('vertical');
  /** Increment 244: below 64rem the rail drops below the content instead of sitting above it. */
  readonly railBelow = input(false, { transform: booleanAttribute });
  /**
   * Unified pass (D4): from 64rem the rail sticks to the top of the window and, when taller than
   * the window, scrolls on its own with an edge shade while more lies above or below. Every panel
   * stays, in the same order. Off by default: a page opts in.
   */
  readonly stickyRail = input(false, { transform: booleanAttribute });

  protected readonly layout = inject(LayoutState);
  protected readonly menuId = `ds-section-menu-${++next}`;
  protected readonly rail = viewChild.required(RailPanelComponent);
  /** The section menu is vertical and supports the collapsed form (it registers with LayoutState). */
  protected readonly collapsible = computed(
    () => this.menu() === 'vertical' && this.layout.menuCanCollapse(),
  );

  constructor() {
    this.layout.enterRecord();
    inject(DestroyRef).onDestroy(() => this.layout.leaveRecord());
  }
}
