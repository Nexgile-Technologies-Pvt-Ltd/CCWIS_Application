import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { type IllustrationName, IllustrationComponent } from './illustration.component';

/**
 * Increment 251 (look kit): an empty state. A decorative illustration, a short title in words, an
 * optional line of help and an optional action (the default slot, e.g. "New report"). The words
 * carry the meaning; the drawing is hidden from assistive technology. Use it where a list, a queue
 * or a search has nothing to show; never to stand in for a failed load (show an error instead).
 */
@Component({
  selector: 'ds-empty-state',
  imports: [IllustrationComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="empty">
      <ds-illustration class="pic" [name]="art()" />
      <p class="title">{{ title() }}</p>
      @if (text()) {
        <p class="text">{{ text() }}</p>
      }
      <div class="actions"><ng-content /></div>
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    /* One empty-state pattern for every module (client direction 2026-11-17): a light dashed panel,
       the picture at one size, a semi-bold heading, a muted description, the action under them. */
    .empty {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      gap: var(--space-2);
      padding: var(--space-5) var(--space-4);
      border: 1px dashed var(--line, var(--border));
      border-radius: var(--radius-md);
      background: color-mix(in srgb, var(--bg-alt) 50%, transparent);
    }
    .pic {
      width: 5.5rem;
      max-width: 100%;
    }
    .title {
      margin: var(--space-1) 0 0;
      font-size: var(--text-md);
      font-weight: 600;
      color: var(--text);
    }
    .text {
      margin: 0;
      max-width: 36rem;
      color: var(--muted);
      font-size: var(--text-sm);
      line-height: 1.45;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: var(--space-2);
      margin-top: var(--space-2);
    }
    .actions:empty {
      display: none;
    }
  `,
})
export class EmptyStateComponent {
  readonly title = input.required<string>();
  readonly text = input<string>('');
  readonly art = input<IllustrationName>('no-results');
}
