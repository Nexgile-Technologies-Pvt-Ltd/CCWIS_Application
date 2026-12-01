import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  linkedSignal,
  type OnInit,
  output,
  signal,
} from '@angular/core';
import type { FormDefinition, FormResponse } from '@ccwis/engine-forms';
import { AlertComponent, FormRendererComponent, IconComponent } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels, formCodeTables } from '../../shared/labels';

/**
 * Increment 178: a configurable CJAMS form on a casework record (the GAP application and
 * disclosure, the adoption planning steps, the permanency plan questions): the answers are saved
 * with If-Match; when the form goes to the supervisor, the send button follows the status.
 * Increment 184 (ADP-3, GAP-3, GAP-7, GAP-8, GAP-14): once the form cannot be changed (sent,
 * approved, or the record moved on) the saved answers are shown read-only; the first save enables
 * the send button and a send updates the status at once, without waiting for a page reload.
 */
@Component({
  selector: 'ccwis-case-form-panel',
  imports: [AlertComponent, FormRendererComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="sub" [attr.aria-label]="heading()">
      <h4 class="h4">
        {{ heading() }}
        @if (current(); as st) {
          <span class="ds-muted"> · {{ statusLabel(st) }}</span>
        }
      </h4>
      @if (problem(); as p) {
        <ds-alert type="error" heading="That did not work" [reference]="p.reference">
          <p>{{ p.message }}</p>
          @for (d of p.details; track $index) {
            <p>{{ d.field ? d.field + ': ' : '' }}{{ d.message }}</p>
          }
        </ds-alert>
      }
      @if (form(); as f) {
        @if (editable() && current() !== 'submitted' && current() !== 'approved') {
          <ds-form-renderer
            [definition]="f"
            [options]="options(f)"
            [initial]="answers() ?? defaults()"
            [submitLabel]="'Save: ' + heading()"
            (submitted)="save($event)"
          />
          @if (submitPath()) {
            <button type="button" class="ds-btn" [disabled]="busy() || !answers()" (click)="submit()">
              <ds-icon name="send" [size]="18" /> Send to my supervisor: {{ heading() }}
            </button>
          }
        } @else if (answers(); as a) {
          <ds-form-renderer [definition]="f" [options]="options(f)" [initial]="a" [readOnly]="true" />
        } @else {
          <p class="ds-muted">Not recorded.</p>
        }
      }
    </section>
  `,
  styleUrl: './removals-section.component.css',
})
export class CaseFormPanelComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly codes = inject(CodeLabels);
  readonly formKey = input.required<string>();
  readonly heading = input.required<string>();
  readonly initial = input<FormResponse | null>(null);
  /** Increment 189 (GAP-14): the answers a form not yet saved starts with. */
  readonly defaults = input<FormResponse | null>(null);
  readonly savePath = input.required<string>();
  readonly version = input(0);
  readonly submitPath = input<string | null>(null);
  readonly status = input<string | null>(null);
  readonly editable = input(false);
  readonly changed = output<string>();

  protected readonly form = signal<FormDefinition | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  /** The answers and status shown: the host's, until this panel saves or sends (increment 184). */
  protected readonly answers = linkedSignal<FormResponse | null>(() => this.initial());
  protected readonly current = linkedSignal<string | null>(() => this.status());

  async ngOnInit(): Promise<void> {
    try {
      const form = await this.api.form(this.formKey());
      await this.codes.load(...formCodeTables(form.definition));
      this.form.set(form.definition);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected options(form: FormDefinition): Record<string, { key: string; label: string }[]> {
    return Object.fromEntries(formCodeTables(form).map((t) => [t, this.codes.options(t)]));
  }

  protected statusLabel(s: string | null): string {
    return (
      {
        none: 'Not sent',
        submitted: 'Waiting for the supervisor',
        returned: 'Returned for changes',
        approved: 'Approved',
      }[s ?? ''] ??
      s ??
      ''
    );
  }

  protected save = (answers: FormResponse) =>
    this.run(async () => {
      await this.api.caseworkPut(this.savePath(), { answers }, this.version());
      this.answers.set(answers);
      return `${this.heading()} saved.`;
    });

  protected submit = () =>
    this.run(async () => {
      await this.api.casework(this.submitPath()!);
      this.current.set('submitted');
      return `${this.heading()} sent to your supervisor.`;
    });

  private async run(work: () => Promise<string>): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    try {
      this.changed.emit(await work());
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
