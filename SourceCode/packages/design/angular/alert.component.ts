import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

export type AlertType = 'info' | 'success' | 'warning' | 'error';

/**
 * One message component for success, warning, info and error (engineering-standard §5a).
 * Errors and warnings are announced assertively; info and success politely. A correlation id,
 * when present, is shown so support can trace the problem.
 */
@Component({
  selector: 'ds-alert',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="alert" [class]="'alert alert-' + type()" [attr.role]="role()">
      <!-- UI refresh 2026-11: an icon per type, so the type is not carried by colour alone. -->
      <svg class="icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
        @switch (type()) {
          @case ('success') {
            <circle cx="12" cy="12" r="10" />
            <path class="mark" d="m7.5 12.5 3 3 6-6.5" />
          }
          @case ('info') {
            <circle cx="12" cy="12" r="10" />
            <path class="mark" d="M12 11v6M12 7.5v.5" />
          }
          @default {
            <path d="M12 2.5 1.8 20.5h20.4L12 2.5Z" />
            <path class="mark" d="M12 9.5v5M12 17.5v.5" />
          }
        }
      </svg>
      <div class="text">
        @if (heading()) {
          <p class="heading">{{ heading() }}</p>
        }
        <div class="body"><ng-content /></div>
        @if (reference()) {
          <p class="ref">
            Reference: <code>{{ reference() }}</code>
          </p>
        }
      </div>
    </div>
  `,
  styles: `
    .alert {
      display: grid;
      grid-template-columns: auto 1fr;
      gap: 0.65rem;
      align-items: start;
      border: 1px solid color-mix(in srgb, var(--info) 30%, var(--surface, var(--bg)));
      border-left: 0.3rem solid var(--info);
      background: var(--info-subtle, var(--bg-alt));
      color: var(--text);
      padding: 0.875rem 1rem;
      margin: 0 0 1rem;
      border-radius: var(--radius-md, 6px);
      line-height: 1.5;
      overflow-wrap: anywhere;
    }
    .alert-success {
      border-color: color-mix(in srgb, var(--success) 30%, var(--surface, var(--bg)));
      border-left-color: var(--success);
      background: var(--success-subtle, var(--bg-alt));
    }
    .alert-warning {
      border-color: color-mix(in srgb, var(--warning) 45%, var(--surface, var(--bg)));
      border-left-color: var(--warning);
      background: var(--warning-subtle, var(--bg-alt));
    }
    .alert-error {
      border-color: color-mix(in srgb, var(--error) 30%, var(--surface, var(--bg)));
      border-left-color: var(--error);
      background: var(--error-subtle, var(--bg-alt));
    }
    .icon {
      margin-top: 0.1rem;
      fill: var(--info);
    }
    .icon .mark {
      fill: none;
      stroke: var(--surface, var(--bg));
      stroke-width: 2.4;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .alert-success .icon {
      fill: var(--success);
    }
    .alert-warning .icon {
      fill: var(--warning);
    }
    .alert-warning .icon .mark {
      stroke: var(--text);
    }
    .alert-error .icon {
      fill: var(--error);
    }
    .text {
      min-width: 0;
    }
    .heading {
      font-weight: 700;
      line-height: 1.35;
      margin: 0 0 0.375rem;
    }
    .body :first-child {
      margin-top: 0;
    }
    .body :last-child {
      margin-bottom: 0;
    }
    .ref {
      font-size: 0.875rem;
      color: var(--muted);
      margin: 0.5rem 0 0;
    }
  `,
})
export class AlertComponent {
  readonly type = input<AlertType>('info');
  readonly heading = input<string>('');
  readonly reference = input<string>('');
  protected readonly role = computed(() =>
    this.type() === 'error' || this.type() === 'warning' ? 'alert' : 'status',
  );
}
