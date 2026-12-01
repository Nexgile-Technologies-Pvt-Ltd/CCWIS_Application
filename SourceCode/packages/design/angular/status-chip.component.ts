import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'error';

const ICONS: Record<Tone, string> = {
  neutral: '●',
  info: 'ℹ',
  success: '✓',
  warning: '!',
  error: '✕',
};

/**
 * Status chip (engineering-standard §5a "Status"): business label, icon and tone together, so
 * meaning never depends on colour alone. Labels come from the workflow definition, not the UI.
 */
@Component({
  selector: 'ds-status-chip',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="chip" [class]="'chip tone-' + tone()" [attr.title]="description() || null"
    ><span class="icon" aria-hidden="true">{{ icon() }}</span
    >{{ label() }}</span
  >`,
  styles: `
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      border: 1px solid var(--border);
      border-radius: 999px;
      padding: 0.1rem 0.6rem;
      font-size: 0.875rem;
      font-weight: 600;
      background: var(--bg);
      color: var(--text);
      white-space: nowrap;
    }
    .icon {
      font-weight: 700;
    }
    .tone-info {
      border-color: var(--info);
    }
    .tone-success {
      border-color: var(--success);
    }
    .tone-warning {
      border-color: var(--warning);
    }
    .tone-error {
      border-color: var(--error);
    }
  `,
})
export class StatusChipComponent {
  readonly label = input.required<string>();
  readonly tone = input<Tone>('neutral');
  readonly description = input<string>('');
  protected readonly icon = computed(() => ICONS[this.tone()]);
}
