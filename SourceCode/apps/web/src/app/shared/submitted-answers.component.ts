import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import type { FormDefinition, FormResponse } from '@ccwis/engine-forms';
import { FormRendererComponent } from '@ccwis/design/angular';
import { toProblem } from '../core/api/api';
import { CcwisApi } from '../core/api/ccwis-api';
import { CodeLabels, formCodeTables } from './labels';

/**
 * The answers someone submitted on a configured form, read-only (increment 117; CJAMS: the
 * supervisor opens the submitted SAFE-C or MFIRA and reviews every answer before approving).
 */
@Component({
  selector: 'ccwis-submitted-answers',
  imports: [FormRendererComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (formKey() && answers()) {
      <button type="button" class="ds-btn small" [attr.aria-expanded]="open()" (click)="toggle()">
        {{ open() ? 'Hide answers' : 'View answers' }}<span class="sr-only"> for {{ label() }}</span>
      </button>
      @if (open()) {
        <div class="answers" role="region" [attr.aria-label]="'Answers: ' + label()">
          @if (problem()) {
            <p class="ds-error" role="alert">{{ problem() }}</p>
          } @else if (definition(); as d) {
            <ds-form-renderer
              [definition]="d"
              [options]="options()"
              [initial]="answers()"
              [readOnly]="true"
            />
          } @else {
            <p class="ds-muted">Loading…</p>
          }
        </div>
      }
    }
  `,
  styles: `
    .answers {
      border-left: 4px solid var(--border);
      margin: 0.5rem 0 0.75rem;
      padding: 0.25rem 0 0.25rem 0.75rem;
      width: 100%;
    }
  `,
})
export class SubmittedAnswersComponent {
  private readonly api = inject(CcwisApi);
  private readonly codes = inject(CodeLabels);
  readonly formKey = input<string | null>(null);
  readonly answers = input<FormResponse | null>(null);
  readonly label = input('the assessment');
  protected readonly open = signal(false);
  protected readonly definition = signal<FormDefinition | null>(null);
  protected readonly problem = signal('');
  protected readonly options = computed(() => {
    const out: Record<string, { key: string; label: string }[]> = {};
    for (const t of formCodeTables(this.definition() ?? { sections: [] })) out[t] = this.codes.options(t);
    return out;
  });

  protected async toggle(): Promise<void> {
    this.open.set(!this.open());
    if (!this.open() || this.definition() || !this.formKey()) return;
    try {
      const { definition } = await this.api.form(this.formKey()!);
      await this.codes.load(...formCodeTables(definition));
      this.definition.set(definition);
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }
}
