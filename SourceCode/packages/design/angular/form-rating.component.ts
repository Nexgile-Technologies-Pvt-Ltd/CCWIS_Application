import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type { FieldDefinition } from '@ccwis/engine-forms';

/**
 * Increment 203: a rating-scale field (0–3 with labels, a 5-point No … Yes) as a native radio group
 * in a fieldset: arrow keys move between points, the legend names the item, every point is a large
 * tile (at least --target-min high) for touch on a tablet. The first radio carries the field id, so
 * the error summary and the form rail jump to it.
 */
@Component({
  selector: 'ds-rating-scale',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <fieldset [attr.aria-describedby]="invalid() ? controlId() + '-error' : null">
      <legend>
        {{ field().label }}
        @if (required()) {
          <span class="req">(required)</span>
        }
      </legend>
      <div class="scale">
        @for (a of anchors(); track a.value; let first = $first) {
          <label class="point" [class.on]="value() === a.value">
            <input
              type="radio"
              [attr.id]="first ? controlId() : null"
              [name]="controlId()"
              [checked]="value() === a.value"
              [disabled]="disabled()"
              [attr.aria-invalid]="invalid() || null"
              (change)="changed.emit(a.value)"
            />
            <span class="words">
              @if (field().scale?.showValues) {
                <span class="value">{{ a.value }}</span>
              }
              {{ a.label }}
              @if (a.hint) {
                <span class="hint">{{ a.hint }}</span>
              }
            </span>
          </label>
        }
      </div>
      <!-- CW-ASMT-008 (client): a point picked by mistake can be cleared, as on the other choices. -->
      @if (value() !== null && !disabled()) {
        <button
          type="button"
          class="btn small clear"
          [attr.aria-label]="'Clear selection: ' + field().label"
          (click)="changed.emit(null)"
        >
          Clear selection
        </button>
      }
    </fieldset>
  `,
  styleUrls: ['./form-fields.css'],
  styles: `
    .scale {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 7.5rem), 1fr));
      gap: 0.5rem;
      margin-top: 0.25rem;
    }
    .point {
      display: flex;
      gap: 0.5rem;
      align-items: center;
      min-height: var(--target-min);
      padding: 0.375rem 0.625rem;
      margin: 0;
      font-weight: 400;
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--bg);
      cursor: pointer;
    }
    .point.on {
      border: 2px solid var(--primary);
      background: color-mix(in srgb, var(--primary) 8%, var(--bg));
      font-weight: 700;
    }
    .words {
      display: flex;
      flex-direction: column;
      line-height: 1.25;
    }
    .value {
      font-weight: 700;
    }
    .hint {
      margin: 0;
      font-size: var(--text-sm);
    }
  `,
})
export class RatingScaleComponent {
  readonly field = input.required<FieldDefinition>();
  readonly value = input<number | null>(null);
  /** The id of the first point (the field's id in the form). */
  readonly controlId = input.required<string>();
  readonly required = input(false);
  readonly invalid = input(false);
  readonly disabled = input(false);
  /** The chosen point, or null when the worker clears it (CW-ASMT-008). */
  readonly changed = output<number | null>();

  protected readonly anchors = computed(() => this.field().scale?.anchors ?? []);
}
