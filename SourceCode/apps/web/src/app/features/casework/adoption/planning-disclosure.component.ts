import {
  ChangeDetectionStrategy,
  Component,
  computed,
  type ElementRef,
  inject,
  input,
  type OnInit,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { type FormDefinition, type FormResponse, missingRequired } from '@ccwis/engine-forms';
import type { ErrorDetail } from '@ccwis/contracts';
import { FormRendererComponent, IconComponent } from '@ccwis/design/angular';
import type { AdoptionStepperView } from '../../../core/api/adoption-types';
import { CcwisApi } from '../../../core/api/ccwis-api';
import { toProblem } from '../../../core/api/api';
import { SessionService } from '../../../core/session/session.service';
import { CodeLabels, formCodeTables } from '../../../shared/labels';
import { incompleteFrom } from './planning-steps';
import { rememberVersion, type SubStepSaved, versionFor } from './planning-save';

/**
 * Increment 281 (ADP2-34, ADP3-1…ADP3-5, ADP3-11, ADP3-13, ADP3-14): the Disclosure checklist, the
 * last sub-step. The disclosure details, who completed it (the signed-in worker by default), the
 * video's 20 Yes/No items (Remarks when No), the siblings and the list of documents uploaded. Save as
 * draft keeps what is given and flags each unanswered item "Please select Yes/No" (D14: "Saved as a
 * draft; N answers missing"); Submit for approval saves, then sends the planning to the supervisor —
 * refused with the "Planning validation" dialog while a required sub-step is incomplete (ADP3-5).
 */
@Component({
  selector: 'ccwis-planning-disclosure',
  imports: [FormRendererComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './planning-substep.css',
  template: `
    @if (form(); as f) {
      <div (input)="touch()" (change)="touch()">
        <ds-form-renderer
          [definition]="f"
          [options]="options()"
          [initial]="view().planning?.disclosure ?? null"
          [context]="context()"
          [readOnly]="!editable()"
          [busy]="busy()"
          [serverErrors]="errors()"
          submitLabel="Submit for approval"
          secondaryLabel="Save as draft"
          (secondary)="draft($event)"
          (submitted)="submit($event)"
        />
      </div>
    }

    <dialog #validation aria-labelledby="pd-val-h" aria-describedby="pd-val-p">
      <h2 id="pd-val-h">
        <span><ds-icon name="warning" [size]="22" /> Planning validation</span>
        <button type="button" class="icon-btn" aria-label="Close" (click)="closeValidation()">
          <ds-icon name="close" [size]="20" />
        </button>
      </h2>
      <p id="pd-val-p">Please complete the following sub-steps to proceed:</p>
      <ul>
        @for (m of incomplete(); track m.key) {
          <li>
            <button type="button" class="ds-btn" (click)="go(m.key)">
              <ds-icon name="arrow_forward" [size]="18" /> {{ m.label }}
            </button>
          </li>
        }
      </ul>
      <div class="actions">
        <button type="button" class="ds-btn primary" (click)="closeValidation()">OK</button>
      </div>
    </dialog>
  `,
})
export class PlanningDisclosureComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  private readonly codes = inject(CodeLabels);
  readonly view = input.required<AdoptionStepperView>();
  readonly editable = input(false);
  readonly saved = output<SubStepSaved>();
  readonly failed = output<unknown>();
  readonly dirty = output<boolean>();
  /** A sub-step named in the planning validation dialog. */
  readonly openSub = output<string>();
  protected readonly form = signal<FormDefinition | null>(null);
  protected readonly busy = signal(false);
  protected readonly errors = signal<readonly ErrorDetail[]>([]);
  protected readonly incomplete = signal<{ key: string; label: string }[]>([]);
  protected readonly context = computed(() => ({
    values: { 'user.name': this.session.session()?.displayName ?? null },
  }));
  protected readonly options = computed(() => {
    const f = this.form();
    return f ? Object.fromEntries(formCodeTables(f).map((t) => [t, this.codes.options(t)])) : {};
  });
  private readonly validation = viewChild.required<ElementRef<HTMLDialogElement>>('validation');

  async ngOnInit(): Promise<void> {
    try {
      const f = (await this.api.form('casework.adoption-disclosure')).definition;
      await this.codes.load(...formCodeTables(f));
      this.form.set(f);
    } catch (err) {
      this.failed.emit(err);
    }
  }

  protected touch(): void {
    if (this.editable()) this.dirty.emit(true);
  }

  /** ADP3-13 (D14): the draft keeps what is given; unanswered items are flagged in place. */
  protected async draft(answers: FormResponse): Promise<void> {
    await this.run(async () => {
      const saved = (await this.put(answers, true)) as { message?: string };
      const f = this.form();
      this.errors.set(
        f ? missingRequired(f, answers).map((m) => ({ field: m.field, code: 'REQUIRED', message: m.message })) : [],
      );
      this.dirty.emit(false);
      this.saved.emit({ message: saved.message ?? 'Adoption checklist saved.', next: false });
    });
  }

  /** ADP3-14: save, then submit the planning for approval. */
  protected async submit(answers: FormResponse): Promise<void> {
    await this.run(async () => {
      await this.put(answers, false);
      this.errors.set([]);
      this.dirty.emit(false);
      try {
        const sent = (await this.api.casework<{ message?: string }>(
          `adoptions/${this.view().id}/disclosure/submit`,
        )) ?? { message: '' };
        this.saved.emit({ message: sent.message || 'Submitted for approval.', next: false });
      } catch (err) {
        const missing = incompleteFrom(toProblem(err).details);
        if (!missing.length) throw err;
        // ADP3-5: the answers are saved; the dialog names the sub-steps to complete.
        this.incomplete.set(missing);
        this.validation().nativeElement.showModal();
        this.saved.emit({ message: 'Adoption checklist saved. Complete the other sub-steps to submit.', next: false });
      }
    });
  }

  protected go(key: string): void {
    this.closeValidation();
    this.openSub.emit(key);
  }

  protected closeValidation(): void {
    this.validation().nativeElement.close();
  }

  private async put(answers: FormResponse, draft: boolean): Promise<unknown> {
    // The version read now: a save just before may have changed it (planning-save.ts).
    const view = this.view();
    const saved = await this.api.caseworkPut(
      `adoptions/${view.id}/disclosure`,
      { answers, draft },
      versionFor(view),
    );
    rememberVersion(view.id, saved);
    return saved;
  }

  private async run(work: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    try {
      await work();
    } catch (err) {
      this.failed.emit(err);
    } finally {
      this.busy.set(false);
    }
  }
}
