import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';
import { IconComponent } from './icon.component';

/**
 * Increment 240 (out-of-home spec OOH-48: "Info icons show which answers are automatic and which
 * are user input"): a field's info button. It toggles a short note (a toggletip: the button keeps
 * `aria-expanded`, the note is announced politely) that says where the field's value comes from.
 */
@Component({
  selector: 'ds-field-info',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      type="button"
      class="info-btn"
      [attr.aria-expanded]="open()"
      [attr.aria-label]="'Data source: ' + label()"
      (click)="open.set(!open())"
      (keydown.escape)="open.set(false)"
    >
      <ds-icon name="info_outline" [size]="18" />
    </button>
    @if (open()) {
      <span class="tip" role="status">{{ text() }}</span>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-1, 0.25rem);
    }
    .info-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 24px;
      min-height: 24px;
      padding: 0;
      border: 0;
      background: transparent;
      color: var(--primary);
      cursor: pointer;
      border-radius: var(--radius-sm, 2px);
    }
    .info-btn:focus-visible {
      outline: 3px solid var(--focus);
      outline-offset: 2px;
    }
    .tip {
      font-weight: 400;
      font-size: var(--text-sm, 0.875rem);
      background: var(--surface-sunken);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm, 2px);
      padding: var(--space-1, 0.25rem) var(--space-2, 0.5rem);
    }
  `,
})
export class FieldInfoComponent {
  /** The field's label (the button's accessible name says "Data source: <label>"). */
  readonly label = input.required<string>();
  /** Where the value comes from, e.g. "User input" or "Automatic: …". */
  readonly text = input.required<string>();
  protected readonly open = signal(false);
}
