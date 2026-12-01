import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconComponent } from '@ccwis/design/angular';
import { splitLink } from './main-nav';
import { NavState } from './nav-state.service';

/**
 * Increment 199: the destinations of the main navigation. Used by the left side navigation (expanded
 * or icons only) and the phone Menu. Collapsed, each link keeps its words as its accessible name;
 * they are visually hidden.
 *
 * Increment 224 (intake redesign): in the expanded side navigation a group with two or more
 * destinations for this user is an expandable item (a disclosure button with `aria-expanded`, its
 * list named by it), open by itself when it holds the current page; a one-destination group is a
 * plain link. The current page is a soft blue pill with bold text and `aria-current="page"` (one
 * active item). The phone Menu (`sections`) and the icon rail keep every link in view, under the
 * group names as labelled sections.
 */
@Component({
  selector: 'ccwis-nav-links',
  imports: [IconComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul class="groups" [class.icons]="collapsed()">
      @for (g of nav.groups(); track g.id) {
        <li class="group" [class.current]="nav.active() === g.id">
          @if (g.menu && !collapsed() && !sections()) {
            <button
              type="button"
              class="item toggle"
              [id]="prefix() + '-' + g.id"
              [attr.aria-expanded]="nav.isOpen(g.id)"
              [attr.aria-controls]="prefix() + '-' + g.id + '-list'"
              (click)="nav.toggleGroup(g.id)"
            >
              <ds-icon [name]="g.icon" [size]="20" />
              <span class="label">{{ g.label }}</span>
              <ds-icon
                class="chevron"
                [name]="nav.isOpen(g.id) ? 'expand_less' : 'expand_more'"
                [size]="18"
              />
            </button>
            <ul
              class="sub"
              [id]="prefix() + '-' + g.id + '-list'"
              [attr.aria-labelledby]="prefix() + '-' + g.id"
              [hidden]="!nav.isOpen(g.id)"
            >
              @for (i of g.items; track i.link) {
                <li>
                  <a
                    class="item"
                    [routerLink]="path(i.link)"
                    [queryParams]="query(i.link)"
                    [class.active]="nav.current() === i.link"
                    [attr.aria-current]="nav.current() === i.link ? 'page' : null"
                    (click)="chosen.emit()"
                  >
                    <ds-icon [name]="i.icon" [size]="18" />
                    <span class="label">{{ i.label }}</span>
                  </a>
                </li>
              }
            </ul>
          } @else {
            @if (g.menu) {
              <span class="group-label" [id]="prefix() + '-' + g.id">{{ g.label }}</span>
            }
            <ul [attr.aria-labelledby]="g.menu ? prefix() + '-' + g.id : null">
              @for (i of g.items; track i.link) {
                <li>
                  <a
                    class="item"
                    [routerLink]="path(i.link)"
                    [queryParams]="query(i.link)"
                    [class.active]="nav.current() === i.link"
                    [attr.aria-current]="nav.current() === i.link ? 'page' : null"
                    (click)="chosen.emit()"
                  >
                    <ds-icon [name]="i.icon" [size]="20" />
                    <span class="label">{{ i.label }}</span>
                  </a>
                </li>
              }
            </ul>
          }
        </li>
      }
    </ul>
  `,
  styles: `
    :host {
      display: block;
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .group {
      padding: 0.1rem 0;
    }
    .group-label {
      display: block;
      margin: var(--space-2) var(--space-3) var(--space-1);
      font-size: var(--text-xs);
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--muted);
    }
    /* The section holding the current page: its label in the darker primary. */
    .current > .group-label {
      color: var(--primary-dark);
    }
    .item {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      width: calc(100% - 2 * var(--space-2));
      min-height: var(--target-min);
      margin: 0 var(--space-2);
      padding: 0 var(--space-3);
      font: inherit;
      color: var(--text);
      font-weight: 600;
      text-align: left;
      text-decoration: none;
      background: none;
      border: 0;
      border-radius: var(--radius-md);
      cursor: pointer;
    }
    .item:hover {
      background: var(--surface-sunken);
      text-decoration: underline;
    }
    .toggle .label {
      flex: 1;
    }
    .chevron {
      color: var(--muted);
    }
    .sub .item {
      min-height: 2.5rem;
      padding-left: 2.6rem;
      font-weight: 500;
    }
    /* The current page: one soft blue pill, bold darker primary text (and aria-current, not colour alone). */
    .item.active {
      color: var(--primary-dark);
      font-weight: 700;
      background: var(--primary-subtle);
      /* Unified pass (board left nav): a bar at the start marks the current page clearly. */
      box-shadow: inset 0.2rem 0 0 var(--primary);
    }
    .icons .item.active {
      box-shadow: inset 0 -0.2rem 0 var(--primary);
    }
    /* The group holding the current page: its button in the darker primary, bold, its icon tinted. */
    .current > .toggle {
      color: var(--primary-dark);
      font-weight: 700;
    }
    .current > .toggle ds-icon:first-child,
    .item.active ds-icon {
      color: var(--primary);
    }
    .item:focus-visible {
      outline-offset: -0.2rem;
    }
    /* Icons only: the words stay the links' accessible names; the side navigation shows a tooltip. */
    .icons .group-label,
    .icons .label {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
    .icons .item {
      justify-content: center;
      width: var(--target-min);
      margin: 0 auto;
      padding: 0;
    }
  `,
})
export class NavLinksComponent {
  protected readonly nav = inject(NavState);
  /** Icons only (the words are visually hidden). */
  readonly collapsed = input(false);
  /** Increment 224: every link in view under its group name (the phone Menu). */
  readonly sections = input(false);
  /** Prefix for the group label ids (the side navigation and the phone Menu are both in the page). */
  readonly prefix = input('nav');
  /** A destination was chosen. */
  readonly chosen = output<void>();
  protected readonly path = (link: string): string => splitLink(link).path;
  protected readonly query = (link: string): Record<string, string> | null => {
    const q = splitLink(link).query;
    return Object.keys(q).length ? q : null;
  };
}
