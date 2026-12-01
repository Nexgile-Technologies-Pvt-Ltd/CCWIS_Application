import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  type OnDestroy,
  output,
  untracked,
  viewChild,
} from '@angular/core';
import type { FormDefinition, FormResponse } from '@ccwis/engine-forms';
import {
  type FormContext,
  FormRendererComponent,
  type FormUploadRequest,
  type OptionItem,
  type RailApproval,
  type RailFollowUp,
  type StepDraft,
} from '@ccwis/design/angular';
import { CcwisApi } from '../core/api/ccwis-api';
import { AssessmentFormRail } from './assessment-form-rail';
import { DocumentUploadDialogComponent } from './document-upload-dialog.component';

/**
 * Increment 206 (host wiring every instrument batch uses): an assessment form on a case page. It
 * renders the form (increment 203 renderer) and, for a stepper form,
 * - shows the form rail in the page's rail slot (`AssessmentFormRail`), with the approval trail the
 *   host passes (`approvalTrail` of the instance's history) and the follow-ups (increment 205, `railFollowUps`);
 * - re-emits each step's draft save as `(stepSaved)`: the host keeps it as a draft (create on the
 *   first save, then revise; `StepDrafts`);
 * - stores a checklist upload with the documents module (the upload dialog, filed on the case) and
 *   ticks the document received; `(attached)` gives the host the document id to save with the
 *   instance (the increment 201 documents checklist).
 * A one-page form behaves as before (`submitted`, `secondary`).
 */
@Component({
  selector: 'ccwis-assessment-form',
  imports: [FormRendererComponent, DocumentUploadDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-form-renderer
      [definition]="definition()"
      [options]="options()"
      [initial]="initial()"
      [context]="context()"
      [busy]="busy()"
      [submitLabel]="submitLabel()"
      [secondaryLabel]="secondaryLabel()"
      draftLabel="Save as draft"
      (submitted)="submitted.emit($event)"
      (secondary)="secondary.emit($event)"
      (stepSaved)="stepSaved.emit($event)"
      (upload)="upload($event)"
    />
    <ccwis-document-upload-dialog
      [subjectType]="subjectType()"
      [subjectId]="subjectId()"
      (uploaded)="uploaded($event)"
    />
  `,
})
export class AssessmentFormComponent implements OnDestroy {
  private readonly api = inject(CcwisApi);
  private readonly rail = inject(AssessmentFormRail);
  readonly definition = input.required<FormDefinition>();
  readonly options = input<Readonly<Record<string, readonly OptionItem[]>>>({});
  readonly initial = input<FormResponse | null>(null);
  readonly context = input<FormContext>({});
  readonly busy = input(false);
  readonly submitLabel = input('Submit for approval');
  readonly secondaryLabel = input('Save as draft');
  /** Where an upload is filed (e.g. `investigation.case`, `casework.service-case`) and the record. */
  readonly subjectType = input.required<string>();
  readonly subjectId = input.required<string>();
  /** The instance's approval trail (`approvalTrail`); empty for a new one. */
  readonly trail = input<readonly RailApproval[]>([]);
  /** Increment 205: the follow-ups linked to the form (`railFollowUps`). */
  readonly followUps = input<readonly RailFollowUp[]>([]);
  /** Increment 205: a linked follow-up's "Start the assessment" was chosen (its key). */
  readonly startFollowUp = output<string>();
  readonly submitted = output<FormResponse>();
  readonly secondary = output<FormResponse>();
  readonly stepSaved = output<StepDraft>();
  /** A document uploaded from the form's checklist (save its id with the instance). */
  readonly attached = output<string>();

  private readonly form = viewChild(FormRendererComponent);
  private readonly dialog = viewChild.required(DocumentUploadDialogComponent);
  private pending: FormUploadRequest | null = null;

  constructor() {
    effect(() => {
      const form = this.form();
      const stepper = !!this.definition().stepper;
      const trail = this.trail();
      const followUps = this.followUps();
      untracked(() => {
        if (!form || !stepper) return this.rail.clear(this);
        this.rail.show({
          model: () => form.rail(),
          jump: (field) => form.jumpTo(field),
          trail,
          followUps,
          follow: (key) => this.startFollowUp.emit(key),
          owner: this,
        });
      });
    });
  }

  ngOnDestroy(): void {
    this.rail.clear(this);
  }

  protected upload(request: FormUploadRequest): void {
    this.pending = request;
    this.dialog().open();
  }

  protected async uploaded(id: string): Promise<void> {
    const request = this.pending;
    this.pending = null;
    if (!request) return;
    const doc = await this.api.documentsGet<{ title?: string }>(id).catch(() => null);
    request.attach(id, doc?.title || request.document.label);
    this.attached.emit(id);
  }
}
