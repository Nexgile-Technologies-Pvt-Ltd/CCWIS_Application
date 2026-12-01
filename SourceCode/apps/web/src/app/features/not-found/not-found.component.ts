import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { EmptyStateComponent } from '@ccwis/design/angular';

/**
 * Page not found. Increment 256 (look kit): the kit's empty state with its "no results" drawing,
 * under the page's h1; the words and the link home are unchanged.
 */
@Component({
  selector: 'ccwis-not-found',
  imports: [RouterLink, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    /* Phase 2: a centred status panel - the heading and the card share one readable column. */
    :host {
      display: block;
      max-width: 44rem;
      margin: var(--space-6) auto 0;
    }
    h1 {
      margin: 0 0 var(--space-4);
      text-align: center;
    }
    .ds-card {
      border-top: 4px solid var(--primary);
      padding: var(--space-6) var(--space-6) var(--space-5);
    }
    .ds-card .ds-btn {
      min-height: 2.75rem;
      margin-top: var(--space-2);
    }
    @media (max-width: 40rem) {
      :host {
        margin-top: var(--space-2);
      }
      h1 {
        text-align: left;
      }
      .ds-card {
        padding: var(--space-4) var(--space-3);
      }
    }
  `,
  template: `
    <h1>Page not found</h1>
    <div class="ds-card">
      <ds-empty-state title="The page you asked for does not exist or has moved." art="no-results">
        <a class="ds-btn primary" routerLink="/app/home">Go to your home page</a>
      </ds-empty-state>
    </div>
  `,
})
export class NotFoundComponent {}
