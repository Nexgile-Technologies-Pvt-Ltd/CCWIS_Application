import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { BreadcrumbComponent, type Crumb, IconComponent } from '@ccwis/design/angular';

/**
 * Mockups 2026-11-06 (supervisor Approval Queue and My Team): the page header with an icon tile
 * before the title: breadcrumb, a decorative icon in the theme's primary colour, the page's single
 * h1 and a subtitle. Built here for now because `ds-page-header` has no icon input; it belongs in
 * `ds-page-header` (an appended `icon` input) once the workspace branch is stacked.
 */
@Component({
  selector: 'ccwis-work-page-header',
  imports: [BreadcrumbComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-breadcrumb [crumbs]="crumbs()" />
    <div class="row">
      <span class="badge" aria-hidden="true"><ds-icon [name]="icon()" [size]="30" /></span>
      <div class="words">
        <h1>{{ title() }}</h1>
        @if (subtitle()) {
          <p class="sub">{{ subtitle() }}</p>
        }
      </div>
      <div class="actions"><ng-content /></div>
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .row {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      margin: var(--space-1) 0 var(--space-4);
    }
    .badge {
      flex: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 3rem;
      height: 3rem;
      border-radius: var(--radius-md);
      background: var(--primary-subtle);
      color: var(--primary);
    }
    .words {
      flex: 1 1 auto;
      min-width: 0;
    }
    h1 {
      margin: 0;
      font-size: 1.75rem;
      line-height: var(--leading-tight);
    }
    .sub {
      margin: 0.2rem 0 0;
      color: var(--muted);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }
    .actions:empty {
      display: none;
    }
    @media (max-width: 30rem) {
      .badge {
        width: 2.5rem;
        height: 2.5rem;
      }
      h1 {
        font-size: 1.5rem;
      }
    }
  `,
})
export class WorkPageHeaderComponent {
  readonly title = input.required<string>();
  readonly subtitle = input('');
  readonly crumbs = input<readonly Crumb[]>([]);
  /** A USWDS sprite icon name (decorative). */
  readonly icon = input('verified_user');
}
