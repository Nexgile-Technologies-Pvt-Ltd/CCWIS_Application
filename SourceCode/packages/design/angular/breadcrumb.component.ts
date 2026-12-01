import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

export interface Crumb {
  readonly label: string;
  readonly link?: string;
}

/**
 * Increment 251 (look kit): the breadcrumb, "Where am I?", on its own so a record page without a
 * `ds-page-header` (an intake report, a case) shows the same trail. The last crumb is the current
 * page (`aria-current`); the others link back.
 */
@Component({
  selector: 'ds-breadcrumb',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (crumbs().length) {
      <nav aria-label="Breadcrumb">
        <ol>
          @for (c of crumbs(); track c.label) {
            <li>
              @if (c.link) {
                <a [routerLink]="c.link">{{ c.label }}</a>
              } @else {
                <span aria-current="page">{{ c.label }}</span>
              }
            </li>
          }
        </ol>
      </nav>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    ol {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem;
      list-style: none;
      padding: 0;
      margin: 0 0 0.5rem;
      font-size: 0.875rem;
    }
    li + li::before {
      content: '›';
      margin-right: 0.25rem;
      color: var(--muted);
    }
  `,
})
export class BreadcrumbComponent {
  readonly crumbs = input<readonly Crumb[]>([]);
}
