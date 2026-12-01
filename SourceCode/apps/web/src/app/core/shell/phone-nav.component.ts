import {
  ChangeDetectionStrategy,
  Component,
  effect,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { IconComponent, LayoutState } from '@ccwis/design/angular';
import { filter } from 'rxjs';
import { splitLink } from './main-nav';
import { NavLinksComponent } from './nav-links.component';
import { NavState } from './nav-state.service';

/**
 * Increment 199: on phones (below 48rem) there is no side navigation. One Menu button in the header
 * opens every destination, under its group name, in a modal dialog (the native `<dialog>`: the rest
 * of the page is inert, so focus stays inside; Escape or Close closes it; focus returns to Menu).
 */
@Component({
  selector: 'ccwis-phone-nav',
  imports: [IconComponent, NavLinksComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (nav.groups().length) {
      <button
        #menu
        type="button"
        class="menu"
        aria-haspopup="dialog"
        [attr.aria-expanded]="open()"
        aria-controls="phone-nav"
        (click)="show()"
      >
        <ds-icon name="menu" [size]="22" />
        <span class="sr-only">Menu</span>
      </button>
      <dialog
        #dialog
        id="phone-nav"
        aria-labelledby="phone-nav-title"
        (close)="closed()"
        (keydown)="trap($event)"
        (click)="onBackdrop($event)"
      >
        <div class="sheet">
          <div class="head">
            <h2 id="phone-nav-title">Menu</h2>
            <button type="button" class="close" (click)="hide()">
              <ds-icon name="close" [size]="22" />
              <span class="sr-only">Close menu</span>
            </button>
          </div>
          <nav aria-label="Main">
            <ccwis-nav-links prefix="phone-nav" [sections]="true" (chosen)="hide()" />
          </nav>
          <!-- Unified pass: the side navigation's Quick actions (same links, same permissions) are
               reachable on a phone too, under the destinations. -->
          @if (nav.quickActions().length) {
            <section class="quick" aria-labelledby="phone-quick-h">
              <h3 id="phone-quick-h">Quick actions</h3>
              <ul>
                @for (a of nav.quickActions(); track a.link) {
                  <li>
                    <a [routerLink]="path(a.link)" [queryParams]="query(a.link)" (click)="hide()">
                      <ds-icon [name]="a.icon" [size]="20" />
                      <span>{{ a.label }}</span>
                    </a>
                  </li>
                }
              </ul>
            </section>
          }
        </div>
      </dialog>
    }
  `,
  styles: `
    :host {
      display: none;
    }
    @media (max-width: 47.99rem) {
      :host {
        display: inline-flex;
      }
    }
    .menu,
    .close {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-1);
      min-height: var(--target-min);
      min-width: var(--target-min);
      padding: 0 var(--space-1);
      font: inherit;
      font-weight: 700;
      color: inherit;
      background: none;
      border: 1px solid transparent;
      border-radius: var(--radius-md);
      cursor: pointer;
    }
    .menu:hover,
    .close:hover {
      background: color-mix(in srgb, currentColor 10%, transparent);
    }
    dialog {
      margin: 0;
      padding: 0;
      width: min(20rem, 88vw);
      max-width: none;
      height: 100%;
      max-height: none;
      background: var(--surface);
      color: var(--text);
      border: 0;
      border-right: 1px solid var(--border);
      box-shadow: var(--elev-3);
      overflow-y: auto;
    }
    .sheet {
      min-height: 100%;
    }
    dialog::backdrop {
      background: color-mix(in srgb, var(--text) 45%, transparent);
    }
    .head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: var(--space-2) var(--space-2) var(--space-2) var(--space-4);
      border-bottom: 1px solid var(--border);
    }
    h2 {
      margin: 0;
      font-size: var(--text-lg);
    }
    nav {
      padding: var(--space-2) 0;
    }
    .quick {
      margin: var(--space-2) 0 0;
      padding: var(--space-2) 0 var(--space-4);
      border-top: 1px solid var(--line-soft, var(--border));
    }
    .quick h3 {
      margin: var(--space-2) var(--space-3) var(--space-1);
      font-size: var(--text-xs);
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--muted);
    }
    .quick ul {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .quick a {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      min-height: var(--target-min);
      margin: 0 var(--space-2);
      padding: 0 var(--space-3);
      color: var(--text);
      font-weight: 600;
      text-decoration: none;
      border-radius: var(--radius-md);
    }
    .quick a:hover {
      background: var(--surface-sunken);
      text-decoration: underline;
    }
    .quick a:focus-visible {
      outline-offset: -0.2rem;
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
export class PhoneNavComponent {
  protected readonly nav = inject(NavState);
  private readonly layout = inject(LayoutState);
  protected readonly open = signal(false);
  protected readonly path = (link: string): string => splitLink(link).path;
  protected readonly query = (link: string): Record<string, string> | null => {
    const q = splitLink(link).query;
    return Object.keys(q).length ? q : null;
  };
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');
  private readonly menu = viewChild<ElementRef<HTMLButtonElement>>('menu');

  constructor() {
    inject(Router)
      .events.pipe(
        filter((e) => e instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.hide());
    // Growing past a phone width closes the dialog (the side navigation takes over).
    effect(() => {
      if (!this.layout.phone()) this.hide();
    });
  }

  protected show(): void {
    const dialog = this.dialog()?.nativeElement;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    this.open.set(true);
  }

  protected hide(): void {
    const dialog = this.dialog()?.nativeElement;
    if (dialog?.open) dialog.close();
  }

  /** The dialog closed (Escape, Close, a destination or a click on the backdrop): focus returns. */
  protected closed(): void {
    if (!this.open()) return;
    this.open.set(false);
    this.menu()?.nativeElement.focus();
  }

  protected onBackdrop(e: MouseEvent): void {
    if (e.target === this.dialog()?.nativeElement) this.hide();
  }

  /** Tab from the last control goes to the first, Shift+Tab from the first to the last. */
  protected trap(e: KeyboardEvent): void {
    if (e.key !== 'Tab') return;
    const dialog = this.dialog()?.nativeElement;
    if (!dialog) return;
    const stops = Array.from(dialog.querySelectorAll<HTMLElement>('a[href], button'));
    const first = stops[0];
    const last = stops[stops.length - 1];
    const at = dialog.ownerDocument.activeElement;
    if (e.shiftKey && (at === first || at === dialog)) {
      e.preventDefault();
      last?.focus();
    } else if (!e.shiftKey && at === last) {
      e.preventDefault();
      first?.focus();
    }
  }
}
