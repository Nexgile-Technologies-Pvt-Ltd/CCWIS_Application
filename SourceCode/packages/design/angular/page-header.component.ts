import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { BreadcrumbComponent, type Crumb } from './breadcrumb.component';
import { type IllustrationName, IllustrationComponent } from './illustration.component';

/**
 * Breadcrumbs and the page's single h1: "Where am I?" (engineering-standard §5a Navigation, Usability).
 *
 * Increment 251 (look kit): the page header of every module. The breadcrumb (`ds-breadcrumb`), the
 * title and subtitle, an optional decorative illustration (`art`, `aria-hidden`, from 80rem) and
 * the actions (the default slot: the navy primary action, e.g. `<a class="ds-btn primary">`).
 * A role's Workspace uses `ds-greeting-header` instead.
 */
@Component({
  selector: 'ds-page-header',
  imports: [BreadcrumbComponent, IllustrationComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-breadcrumb [crumbs]="crumbs()" />
    <div class="row">
      <div>
        <h1>{{ title() }}</h1>
        @if (subtitle()) {
          <p class="sub">{{ subtitle() }}</p>
        }
      </div>
      <div class="actions">
        @if (art()) {
          <ds-illustration class="art" [name]="art() || 'family'" faded />
        }
        <ng-content />
      </div>
    </div>
  `,
  styles: `
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 1rem;
      align-items: flex-start;
      justify-content: space-between;
      margin-bottom: 1rem;
    }
    h1 {
      margin: 0;
      font-size: 1.75rem;
    }
    .sub {
      margin: 0.25rem 0 0;
      color: var(--muted);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    /* Unified pass (U-GRID): a long subtitle wraps beside the primary action instead of pushing it
       (and the drawing) onto a line of its own. */
    .row > div:first-child {
      flex: 1 1 24rem;
      min-width: 0;
    }
    .actions {
      flex: 0 1 auto;
      align-items: center;
    }
    /* Increment 224: the quiet header illustration, from 80rem. */
    .art {
      width: 12rem;
      height: 4rem;
      margin-right: var(--space-4);
    }
    @media (max-width: 79.99rem) {
      .art {
        display: none;
      }
    }
  `,
})
export class PageHeaderComponent {
  readonly title = input.required<string>();
  readonly subtitle = input<string>('');
  readonly crumbs = input<readonly Crumb[]>([]);
  /** Increment 251: a decorative illustration beside the actions; '' for none. */
  readonly art = input<IllustrationName | ''>('');
}
