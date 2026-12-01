import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * Sticky action bar (increment 192, docs/design/ux-redesign-2026-11.md "Forms"): the save and
 * submit buttons of a long form or record section stay at the bottom of the viewport while the
 * worker scrolls. A status line (`status`, announced politely) says what is unsaved or blocking.
 * Buttons are projected; the primary action goes last (on the right).
 */
@Component({
  selector: 'ds-action-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="bar" role="region" [attr.aria-label]="label()">
      <p class="status" aria-live="polite">{{ status() }}</p>
      <div class="buttons"><ng-content /></div>
    </div>
  `,
  styles: `
    :host {
      display: block;
      position: sticky;
      bottom: 0;
      z-index: 5;
      margin-top: var(--space-4);
    }
    .bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2) var(--space-4);
      min-height: var(--action-bar-h);
      padding: var(--space-2) var(--space-4);
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius-lg) var(--radius-lg) 0 0;
      box-shadow: var(--elev-3);
    }
    .status {
      margin: 0;
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .buttons {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
      margin-left: auto;
    }
    @media (max-width: 40rem) {
      .buttons {
        width: 100%;
      }
    }
  `,
})
export class ActionBarComponent {
  /** The landmark name, e.g. "Report actions". */
  readonly label = input<string>('Actions');
  readonly status = input<string>('');
}
