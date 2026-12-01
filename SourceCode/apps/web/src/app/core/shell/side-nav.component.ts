import { ChangeDetectionStrategy, Component, ElementRef, HostListener, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconComponent } from '@ccwis/design/angular';
import { splitLink } from './main-nav';
import { NavLinksComponent } from './nav-links.component';
import { NavState } from './nav-state.service';

interface Tip {
  readonly text: string;
  readonly top: number;
  readonly left: number;
}

/**
 * Increment 199: the LEFT application navigation (product owner's rules §4), from 48rem (768px).
 * Labelled sections of destinations (`ccwis-nav-links`); one button collapses it to an icon rail
 * (remembered per user) and expands it again. It collapses by itself on record pages and tablet
 * widths. Collapsed, a link's name shows as a tooltip on hover or keyboard focus (it stays while
 * the pointer moves onto it; Escape dismisses it). It sits beside the content and scrolls on its
 * own, so it never covers the focused element.
 * Increment 224 (intake redesign): a light panel; under the links a collapsible Quick Actions card
 * (core/shell/main-nav.ts QUICK_ACTIONS, permission-gated), shown while the navigation is expanded.
 */
@Component({
  selector: 'ccwis-side-nav',
  imports: [IconComponent, NavLinksComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.collapsed]': 'nav.collapsed()' },
  template: `
    @if (nav.groups().length) {
      <div
        class="side-nav"
        (mouseover)="showTip($event)"
        (focusin)="showTip($event)"
        (mouseout)="leave($event)"
        (focusout)="tip.set(null)"
        (scroll)="onScroll()"
      >
        <nav aria-label="Main">
          <button
            type="button"
            class="collapse"
            [attr.aria-expanded]="!nav.collapsed()"
            aria-controls="side-nav-links"
            (click)="nav.toggle(); tip.set(null)"
          >
            <ds-icon [name]="nav.collapsed() ? 'last_page' : 'first_page'" [size]="20" />
            <span class="label">{{ nav.collapsed() ? 'Expand navigation' : 'Collapse navigation' }}</span>
          </button>
          <ccwis-nav-links id="side-nav-links" prefix="side-nav" [collapsed]="nav.collapsed()" />
        </nav>
        <!-- Increment 224 (intake redesign): Quick Actions, shortcuts to pages the user may already open. -->
        @if (nav.quickActions().length && !nav.collapsed()) {
          <section class="quick" aria-labelledby="quick-actions-h">
            <h2 id="quick-actions-h">
              <button
                type="button"
                class="quick-toggle"
                [attr.aria-expanded]="nav.quickOpen()"
                aria-controls="quick-actions-list"
                (click)="nav.quickOpen.set(!nav.quickOpen())"
              >
                <ds-icon name="star" [size]="18" />
                <span class="label">Quick actions</span>
                <ds-icon [name]="nav.quickOpen() ? 'expand_less' : 'expand_more'" [size]="18" />
              </button>
            </h2>
            <ul id="quick-actions-list" [hidden]="!nav.quickOpen()">
              @for (a of nav.quickActions(); track a.link) {
                <li>
                  <a [routerLink]="path(a.link)" [queryParams]="query(a.link)">
                    <ds-icon [name]="a.icon" [size]="18" />
                    <span class="label">{{ a.label }}</span>
                  </a>
                </li>
              }
            </ul>
          </section>
        }
      </div>
      @if (tip(); as t) {
        <span
          class="tip"
          aria-hidden="true"
          [style.top.px]="t.top"
          [style.left.px]="t.left"
          (mouseleave)="tip.set(null)"
          >{{ t.text }}</span
        >
      }
    }
  `,
  styles: `
    .quick {
      margin: var(--space-4) var(--space-2) 0;
      background: var(--bg);
      border: 1px solid color-mix(in srgb, var(--border) 60%, var(--bg));
      border-radius: var(--radius-card, 12px);
      box-shadow: var(--elev-card, var(--elev-1));
      overflow: hidden;
    }
    .quick h2 {
      margin: 0;
      font-size: var(--text-md);
    }
    .quick-toggle {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      width: 100%;
      min-height: var(--target-min);
      padding: 0 var(--space-3);
      font: inherit;
      font-weight: 700;
      color: var(--primary-dark);
      background: var(--primary-subtle);
      border: 0;
      cursor: pointer;
      text-align: left;
    }
    .quick-toggle .label {
      flex: 1;
    }
    .quick ul {
      list-style: none;
      margin: 0;
      padding: var(--space-1) 0;
    }
    .quick a {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      min-height: 2.5rem;
      padding: 0 var(--space-3);
      color: var(--text);
      font-size: var(--text-sm);
      text-decoration: none;
    }
    .quick a:hover {
      background: var(--surface-sunken);
      text-decoration: underline;
    }
    .quick a:focus-visible,
    .quick-toggle:focus-visible {
      outline-offset: -0.2rem;
    }
    :host {
      display: block;
      width: 15rem;
      flex: none;
      background: var(--bg);
      border-right: 1px solid color-mix(in srgb, var(--border) 60%, var(--bg));
    }
    :host(.collapsed) {
      width: 4rem;
    }
    .side-nav {
      position: sticky;
      top: 0;
      max-height: 100vh;
      overflow-y: auto;
      padding: var(--space-2) 0 var(--space-4);
    }
    .collapse {
      display: flex;
      align-items: center;
      gap: 0.6rem;
      width: calc(100% - 2 * var(--space-2));
      min-height: var(--target-min);
      margin: 0 var(--space-2) var(--space-1);
      padding: 0 var(--space-2);
      font: inherit;
      font-size: var(--text-sm);
      color: var(--muted);
      background: none;
      border: 1px solid transparent;
      border-radius: var(--radius-md);
      cursor: pointer;
    }
    .collapse:hover {
      background: var(--primary-subtle);
      color: var(--text);
    }
    :host(.collapsed) .collapse {
      justify-content: center;
      width: var(--target-min);
      margin: 0 auto var(--space-1);
      padding: 0;
    }
    :host(.collapsed) .collapse .label {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
    .tip {
      position: fixed;
      z-index: 80;
      transform: translateY(-50%);
      padding: var(--space-1) var(--space-2);
      font-size: var(--text-sm);
      font-weight: 600;
      white-space: nowrap;
      color: var(--bg);
      background: var(--text);
      border-radius: var(--radius-sm);
      box-shadow: var(--elev-2);
    }
    @media (max-width: 47.99rem) {
      :host {
        display: none;
      }
    }
  `,
})
export class SideNavComponent {
  protected readonly nav = inject(NavState);
  protected readonly path = (link: string): string => splitLink(link).path;
  protected readonly query = (link: string): Record<string, string> | null => {
    const q = splitLink(link).query;
    return Object.keys(q).length ? q : null;
  };
  protected readonly tip = signal<Tip | null>(null);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected showTip(e: Event): void {
    this.tipFor((e.target as HTMLElement | null)?.closest('a, button') ?? null);
  }

  private tipFor(target: Element | null): void {
    if (!this.nav.collapsed() || !target) return;
    const text = target.querySelector('.label')?.textContent?.trim();
    if (!text) return;
    const box = target.getBoundingClientRect();
    this.tip.set({ text, top: box.top + box.height / 2, left: box.right + 4 });
  }

  /** The tooltip stays while the pointer moves from the link onto it. */
  protected leave(e: MouseEvent): void {
    const to = e.relatedTarget as HTMLElement | null;
    if (to?.classList.contains('tip')) return;
    if (to && (e.currentTarget as HTMLElement).contains(to)) return;
    this.tip.set(null);
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    this.tip.set(null);
  }

  /** Scrolling moves the tooltip with a focused link (focus may scroll the list), else hides it. */
  @HostListener('window:scroll')
  protected onScroll(): void {
    if (!this.tip()) return;
    const focused = this.host.nativeElement.ownerDocument.activeElement;
    if (focused && this.host.nativeElement.contains(focused)) this.tipFor(focused);
    else this.tip.set(null);
  }
}
