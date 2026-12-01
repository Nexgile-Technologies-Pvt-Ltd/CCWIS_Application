import { booleanAttribute, ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { type IllustrationName, IllustrationComponent } from './illustration.component';
import { firstName, greetingFor } from './look';

/**
 * Increment 251 (look kit; the Workspace greeting of increment 224): the page header of a role's
 * Workspace. A drawn sun (before 18:00) or moon, "Good morning/afternoon/evening, <first name>" as
 * the page's one h1, today's date under it, an optional decorative illustration (from 80rem,
 * `aria-hidden`) and the primary actions (the default slot, e.g. a navy "New report" link).
 *
 * `name` is the session's display name (the first word is used, without the synthetic "SYN"
 * prefix); `now` is the time in milliseconds, so a refresh can move the greeting on.
 */
@Component({
  selector: 'ds-greeting-header',
  imports: [IllustrationComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="hello">
      <span class="sky" [class.badge]="badge()" aria-hidden="true">
        @if (evening()) {
          <svg viewBox="0 0 32 32" width="40" height="40" focusable="false">
            <path class="moon" d="M20 4a12 12 0 1 0 8 20A10 10 0 0 1 20 4z" />
          </svg>
        } @else {
          <svg viewBox="0 0 32 32" width="40" height="40" focusable="false">
            <circle class="sun" cx="16" cy="16" r="7" />
            <g class="rays">
              <path d="M16 2v4M16 26v4M2 16h4M26 16h4M6 6l3 3M23 23l3 3M6 26l3-3M23 9l3-3" />
            </g>
          </svg>
        }
      </span>
      <div class="words">
        <h1>{{ title() || greeting() }}</h1>
        <p class="sub">{{ dateText() }}</p>
      </div>
      @if (art()) {
        <ds-illustration class="art" [name]="art() || 'family'" faded />
      }
      <div class="actions"><ng-content /></div>
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .hello {
      position: relative;
      display: flex;
      align-items: center;
      gap: var(--space-3);
      margin-bottom: var(--space-4);
      min-height: 4.5rem;
    }
    .sky {
      flex: none;
      display: inline-flex;
    }
    /* Mockups 2026-11-06 (append): the sun or moon on a soft square. */
    .sky.badge {
      align-items: center;
      justify-content: center;
      width: 3.25rem;
      height: 3.25rem;
      border-radius: var(--radius-lg);
      background: var(--warning-subtle);
    }
    .sky.badge svg {
      width: 2rem;
      height: 2rem;
    }
    .sun {
      fill: var(--warning);
    }
    .rays {
      stroke: var(--warning);
      stroke-width: 2;
      stroke-linecap: round;
    }
    .moon {
      fill: var(--primary-light);
    }
    .words {
      flex: 1 1 18rem;
      min-width: 0;
      z-index: 1;
    }
    h1 {
      margin: 0;
      font-size: var(--text-2xl);
      line-height: var(--leading-tight);
    }
    .sub {
      margin: var(--space-1) 0 0;
      color: var(--muted);
    }
    .art {
      position: absolute;
      right: 10rem;
      width: 15rem;
      bottom: -1rem;
      height: 5.5rem;
      pointer-events: none;
    }
    .actions {
      z-index: 1;
      display: flex;
      flex: 0 1 auto;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: var(--space-2);
      align-items: center;
      max-width: 100%;
      min-width: 0;
    }
    .actions:empty {
      display: none;
    }
    @media (max-width: 79.99rem) {
      .art {
        display: none;
      }
    }
    @media (max-width: 47.99rem) {
      .hello {
        flex-wrap: wrap;
        align-items: flex-start;
        row-gap: var(--space-2);
      }
      .words {
        flex-basis: calc(100% - 4.5rem);
      }
      .actions {
        flex: 1 0 100%;
        justify-content: flex-start;
        padding-left: calc(3.25rem + var(--space-3));
      }
    }
    @media (max-width: 22rem) {
      .actions {
        padding-left: 0;
      }
    }
  `,
})
export class GreetingHeaderComponent {
  /** The session's display name. */
  readonly name = input<string>('');
  /** The time, in milliseconds (the browser clock by default). */
  readonly now = input<number>(Date.now());
  /** The decorative illustration from 80rem; '' for none. */
  readonly art = input<IllustrationName | ''>('family');
  /** Mockups 2026-11-06 (append): the sun or moon on a soft square, as the approved Workspace. */
  readonly badge = input(false, { transform: booleanAttribute });
  /**
   * Mockups 2026-11-06 (append): a title instead of the greeting ("Case Supervisor Workspace");
   * '' keeps the greeting.
   */
  readonly title = input<string>('');

  protected readonly greeting = computed(
    () => `${greetingFor(new Date(this.now()).getHours())}, ${firstName(this.name())}`,
  );
  protected readonly evening = computed(() => new Date(this.now()).getHours() >= 18);
  protected readonly dateText = computed(() =>
    new Date(this.now()).toLocaleDateString(undefined, {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }),
  );
}
