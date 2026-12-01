import {
  ChangeDetectionStrategy,
  Component,
  computed,
  type ElementRef,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { FormDefinition, FormResponse } from '@ccwis/engine-forms';
import { FormRendererComponent } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { toProblem } from '../../core/api/api';
import { CodeLabels, formCodeTables } from '../../shared/labels';

/** What the pop-up is about: the case, the allegation, the finding chosen and its elements form. */
export interface FindingDialogInput {
  readonly caseId: string;
  readonly version: number;
  readonly allegationId: string;
  readonly type: string;
  readonly finding: string;
  readonly victimName: string;
  readonly victimBirthDate: string | null;
  /** The elements form ('' when the finding has none). */
  readonly formKey: string;
  readonly answers: FormResponse | null;
  /** View only (CJAMS Action "view"). */
  readonly readOnly: boolean;
}

/**
 * Increment 153 (CJAMS "NEGLECT INDICATED" pop-up, v1 @65m58s): choosing a finding opens the
 * elements of that maltreatment type and finding; SAVE records the finding and its elements
 * together ("Investigation findings saved successfully!"). The statute citation is the agency's
 * configuration (the form's guidance text). A native modal dialog: focus stays inside, Esc closes it
 * without saving.
 */
@Component({
  selector: 'ccwis-finding-dialog',
  imports: [FormRendererComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dialog aria-labelledby="finding-dialog-h" (close)="current.set(null)">
      @if (current(); as d) {
        <h2 id="finding-dialog-h">{{ title() }}</h2>
        <p>
          {{ codes.label('maltreatment-type', d.type) }} of {{ d.victimName }} is "{{
            codes.label('finding', d.finding).toUpperCase()
          }}".
        </p>
        @if (problem(); as p) {
          <p class="ds-error" role="alert">{{ p }}</p>
        }
        @if (!d.formKey) {
          <p class="ds-muted">This finding has no elements to record.</p>
          <div class="actions">
            <button type="button" class="ds-btn" (click)="close()">Cancel</button>
            @if (!d.readOnly) {
              <button type="button" class="ds-btn primary" [disabled]="busy()" (click)="save({})">
                Save
              </button>
            }
          </div>
        } @else if (definition(); as def) {
          <ds-form-renderer
            [definition]="def"
            [options]="options()"
            [initial]="d.answers"
            [context]="{ values: { 'victim.birthDate': d.victimBirthDate } }"
            [readOnly]="d.readOnly"
            [busy]="busy()"
            submitLabel="Save"
            (submitted)="save($event)"
          />
          <div class="actions">
            <button type="button" class="ds-btn" (click)="close()">
              {{ d.readOnly ? 'Close' : 'Cancel' }}
            </button>
          </div>
        } @else {
          <p class="ds-muted">Loading the elements…</p>
        }
      }
    </dialog>
  `,
  styles: `
    dialog {
      border: 1px solid var(--border);
      border-radius: var(--radius, 8px);
      background: var(--bg);
      color: var(--text);
      padding: 1.25rem;
      width: min(48rem, calc(100vw - 2rem));
    }
    dialog::backdrop {
      background: var(--backdrop, rgb(0 0 0 / 0.45));
    }
    h2 {
      margin-top: 0;
      font-size: 1.25rem;
    }
    .actions {
      margin-top: 1rem;
      display: flex;
      gap: 0.5rem;
      justify-content: flex-end;
    }
  `,
})
export class FindingDialogComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly saved = output<string>();

  protected readonly current = signal<FindingDialogInput | null>(null);
  protected readonly definition = signal<FormDefinition | null>(null);
  protected readonly problem = signal('');
  protected readonly busy = signal(false);
  protected readonly title = computed(() => {
    const d = this.current();
    if (!d) return '';
    return `${this.codes.label('maltreatment-type', d.type)} ${this.codes.label('finding', d.finding)}`.toUpperCase();
  });
  protected readonly options = computed(() => {
    const def = this.definition();
    if (!def) return {};
    return Object.fromEntries(formCodeTables(def).map((t) => [t, this.codes.options(t)]));
  });
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  async open(input: FindingDialogInput): Promise<void> {
    this.problem.set('');
    this.definition.set(null);
    this.current.set(input);
    this.dialog().nativeElement.showModal();
    if (!input.formKey) return;
    try {
      const def = (await this.api.form(input.formKey)).definition;
      await this.codes.load(...formCodeTables(def));
      this.definition.set(def);
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }

  protected async save(answers: FormResponse): Promise<void> {
    const d = this.current();
    if (!d || d.readOnly) return;
    this.busy.set(true);
    this.problem.set('');
    try {
      const body = { finding: d.finding, ...(d.formKey ? { answers } : {}) };
      await this.api.putCase(d.caseId, `findings/${d.allegationId}`, body, d.version);
      this.close();
      this.saved.emit('Investigation findings saved successfully!');
    } catch (err) {
      const p = toProblem(err);
      this.problem.set([p.message, ...p.details.map((x) => x.message)].join(' '));
    } finally {
      this.busy.set(false);
    }
  }
}
