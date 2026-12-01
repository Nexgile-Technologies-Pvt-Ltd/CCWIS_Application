import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import {
  AlertComponent,
  FormRendererComponent,
  PageHeaderComponent,
  StatusChipComponent,
} from '@ccwis/design/angular';
import type { FormDefinition } from '@ccwis/engine-forms';
import { SCREEN_FORMS, SEED_OPTIONS } from '../../features/generated/forms.generated';
import { GENERATED_SCREENS } from '../../features/generated/screens.generated';

/** Hand-written, per-screen adjustments kept in `<id>.custom.ts` (engineering-standard §5.3). */
export interface ScreenCustomisation {
  readonly intro?: string;
  readonly hiddenFields?: readonly string[];
  readonly submitLabel?: string;
}

/**
 * Renders a screen generated from the prototype model: page header (where am I), purpose (what is
 * happening), the form, and the statuses the screen can show. Saving is wired to the API when the
 * screen's workflow is built (CPS-IR, increment 1).
 */
@Component({
  selector: 'ccwis-generated-screen',
  imports: [PageHeaderComponent, FormRendererComponent, StatusChipComponent, AlertComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (meta(); as m) {
      <ds-page-header
        [title]="m.name"
        [subtitle]="custom().intro ?? m.purpose"
        [crumbs]="[{ label: 'Home', link: '/app/home' }, { label: moduleLabel() }, { label: m.name }]"
      />
      <div aria-live="polite">
        @if (saved()) {
          <ds-alert type="info" heading="Checked, not saved">
            The entries pass validation. Saving connects to the service when this screen's workflow is built.
          </ds-alert>
        }
      </div>
      @if (form(); as f) {
        <ds-form-renderer
          [definition]="f"
          [options]="options"
          [submitLabel]="custom().submitLabel ?? m.actions[0] ?? 'Save'"
          (submitted)="saved.set(true)"
        />
      }
      @if (m.statuses.length) {
        <section aria-labelledby="statuses-heading">
          <h2 id="statuses-heading">Statuses on this screen</h2>
          <ul class="statuses">
            @for (s of m.statuses; track s) {
              <li><ds-status-chip [label]="s" /></li>
            }
          </ul>
        </section>
      }
    } @else {
      <ds-alert type="error">Screen "{{ screenId() }}" is not in the generated set.</ds-alert>
    }
  `,
  styles: `
    .statuses {
      list-style: none;
      padding: 0;
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
  `,
})
export class GeneratedScreenComponent {
  readonly screenId = input.required<string>();
  readonly custom = input<ScreenCustomisation>({});
  protected readonly saved = signal(false);
  protected readonly options = SEED_OPTIONS;
  protected readonly meta = computed(() => GENERATED_SCREENS.find((s) => s.id === this.screenId()));
  protected readonly moduleLabel = computed(() => {
    const module = this.meta()?.module ?? '';
    return module.charAt(0).toUpperCase() + module.slice(1);
  });
  protected readonly form = computed((): FormDefinition | undefined => {
    const base = SCREEN_FORMS[this.screenId()];
    const hidden = new Set(this.custom().hiddenFields ?? []);
    if (!base || hidden.size === 0) return base;
    return {
      ...base,
      sections: base.sections.map((s) => ({ ...s, fields: s.fields.filter((f) => !hidden.has(f.key)) })),
    };
  });
}
