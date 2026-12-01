import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

/**
 * Increment 153: a CJAMS multi-select drop-down as a labelled group of check boxes in a scrolling
 * box, with the chosen values summarised under the label ("Lack of Supervision, Nutritional
 * Deprivation"). A stored value the list no longer offers stays shown and ticked.
 */
@Component({
  selector: 'ccwis-multi-check',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <fieldset class="multi" [disabled]="disabled()" [attr.aria-describedby]="idPrefix() + '-chosen'">
      <legend>{{ label() }}</legend>
      <p class="ds-muted chosen" [id]="idPrefix() + '-chosen'">{{ summary() || 'None selected' }}</p>
      <div class="box">
        @for (o of all(); track o.key; let i = $index) {
          <label class="ds-check">
            <input
              type="checkbox"
              [id]="idPrefix() + '-' + i"
              [checked]="value().includes(o.key)"
              (change)="toggle(o.key, $event)"
            />
            {{ o.label }}
          </label>
        }
      </div>
    </fieldset>
  `,
  styles: `
    .multi {
      border: 0;
      padding: 0;
      margin: 0 0 0.75rem;
      min-width: 0;
    }
    legend {
      font-weight: 600;
      padding: 0;
    }
    .chosen {
      margin: 0.125rem 0 0.25rem;
    }
    .box {
      max-height: 12rem;
      overflow-y: auto;
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 0.25rem 0.5rem;
      background: var(--bg);
    }
    .box .ds-check {
      display: flex;
    }
  `,
})
export class MultiCheckComponent {
  readonly label = input.required<string>();
  readonly idPrefix = input.required<string>();
  readonly options = input<readonly { key: string; label: string }[]>([]);
  readonly value = input<readonly string[]>([]);
  readonly disabled = input(false);
  readonly valueChange = output<string[]>();

  /** The list, plus any stored value it no longer offers (shown as stored). */
  protected readonly all = computed(() => {
    const known = new Set(this.options().map((o) => o.key));
    return [
      ...this.options(),
      ...this.value()
        .filter((v) => !known.has(v))
        .map((v) => ({ key: v, label: v })),
    ];
  });
  protected readonly summary = computed(() =>
    this.all()
      .filter((o) => this.value().includes(o.key))
      .map((o) => o.label)
      .join(', '),
  );

  protected toggle(key: string, event: Event): void {
    const on = (event.target as HTMLInputElement).checked;
    const next = on ? [...this.value(), key] : this.value().filter((v) => v !== key);
    this.valueChange.emit(
      this.all()
        .map((o) => o.key)
        .filter((k) => next.includes(k)),
    );
  }
}
