import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { type CellValue, type FieldDefinition } from '@ccwis/engine-forms';
import { centsToDollars, dollarsToCents } from './form-money';
import { RatingScaleComponent } from './form-rating.component';

/**
 * Increment 203: one answer of a per-person entry (a value in, a value out): text, textarea, number,
 * date, date and time, phone, select, radio, checkbox or rating. Its control carries `controlId`,
 * so an error summary link or the form rail can move focus to it; the error sits under the label
 * and is tied to the control with aria-describedby.
 */
@Component({
  selector: 'ds-form-control',
  imports: [RatingScaleComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let f = field();
    @let errId = controlId() + '-error';
    @switch (f.type) {
      @case ('rating') {
        <ds-rating-scale
          [field]="f"
          [controlId]="controlId()"
          [value]="numberValue()"
          [required]="required()"
          [invalid]="!!error()"
          [disabled]="readOnly()"
          (changed)="valueChange.emit($event)"
        />
      }
      @case ('checkbox') {
        <label class="check">
          <input
            type="checkbox"
            [id]="controlId()"
            [checked]="value() === true"
            [disabled]="readOnly()"
            (change)="valueChange.emit($any($event.target).checked)"
          />
          {{ f.label }}
        </label>
      }
      @case ('radio') {
        <fieldset
          [attr.aria-invalid]="error() ? 'true' : null"
          [attr.aria-describedby]="error() ? errId : null"
        >
          <legend>
            {{ f.label }}
            @if (required()) {
              <span class="req">(required)</span>
            }
          </legend>
          @for (o of options(); track o.key; let first = $first) {
            <label class="check">
              <input
                type="radio"
                [attr.id]="first ? controlId() : null"
                [name]="controlId()"
                [checked]="value() === o.key"
                [disabled]="readOnly()"
                (change)="valueChange.emit(o.key)"
              />
              {{ o.label }}
            </label>
          }
          <!-- CW-ASMT-008 (client): an answer picked by mistake can be cleared before saving. -->
          @if (value() !== null && value() !== undefined && value() !== '' && !readOnly()) {
            <button
              type="button"
              class="btn small clear"
              [attr.aria-label]="'Clear selection: ' + f.label"
              (click)="valueChange.emit(null)"
            >
              Clear selection
            </button>
          }
        </fieldset>
      }
      @default {
        <label [for]="controlId()">
          {{ f.label }}
          @if (required()) {
            <span class="req">(required)</span>
          }
        </label>
      }
    }
    @if (error(); as message) {
      <p class="error" [id]="errId">{{ message }}</p>
    }
    @switch (f.type) {
      @case ('textarea') {
        <textarea
          [id]="controlId()"
          rows="3"
          [value]="text()"
          [readOnly]="readOnly()"
          [attr.aria-invalid]="!!error() || null"
          [attr.aria-describedby]="error() ? errId : null"
          (input)="emitText($any($event.target).value)"
        ></textarea>
      }
      @case ('select') {
        <select
          [id]="controlId()"
          [disabled]="readOnly()"
          [attr.aria-invalid]="!!error() || null"
          [attr.aria-describedby]="error() ? errId : null"
          (change)="emitText($any($event.target).value)"
        >
          <option value="" [selected]="!text()">Select…</option>
          @for (o of options(); track o.key) {
            <option [value]="o.key" [selected]="o.key === text()">{{ o.label }}</option>
          }
        </select>
      }
      @case ('rating') {}
      @case ('checkbox') {}
      @case ('radio') {}
      @default {
        <input
          [id]="controlId()"
          [type]="inputType()"
          [attr.inputmode]="field().type === 'currency' ? 'decimal' : null"
          [value]="text()"
          [readOnly]="readOnly()"
          [class.prefilled]="readOnly()"
          [attr.aria-invalid]="!!error() || null"
          [attr.aria-describedby]="error() ? errId : null"
          (input)="emitText($any($event.target).value)"
        />
      }
    }
  `,
  styleUrls: ['./form-fields.css'],
})
export class FormControlComponent {
  readonly field = input.required<FieldDefinition>();
  readonly value = input<CellValue | undefined>(undefined);
  readonly controlId = input.required<string>();
  readonly options = input<readonly { key: string; label: string }[]>([]);
  readonly error = input<string | null>(null);
  readonly required = input(false);
  readonly readOnly = input(false);
  readonly valueChange = output<CellValue>();

  /** What the worker last typed in a currency field (dollars), kept while it still means the value. */
  private typed: string | undefined;

  protected readonly text = computed(() => {
    const v = this.value();
    if (this.field().type === 'currency') {
      // Money is typed in dollars and stored as integer cents (demo validation video 15b, B14).
      const typed = this.typed;
      if (typed !== undefined && Object.is(dollarsToCents(typed), v ?? null)) return typed;
      return centsToDollars(v);
    }
    return v === undefined || v === null || typeof v === 'boolean' ? '' : String(v);
  });

  protected readonly numberValue = computed(() => {
    const v = this.value();
    return typeof v === 'number' ? v : null;
  });

  protected readonly inputType = computed(() => {
    const t = this.field().type;
    if (t === 'datetime') return 'datetime-local';
    // Money is a text box in decimal mode (a number box moves the caret while its text is set).
    if (t === 'number') return 'number';
    if (t === 'phone') return 'tel';
    return t === 'date' ? 'date' : 'text';
  });

  /** Empty is null; a number field's text becomes a number. */
  protected emitText(raw: string): void {
    const t = this.field().type;
    if (t === 'currency') {
      this.typed = raw;
      this.valueChange.emit(dollarsToCents(raw));
    } else if (raw === '') this.valueChange.emit(null);
    else this.valueChange.emit(t === 'number' ? Number(raw) : raw);
  }
}
