import { ChangeDetectionStrategy, Component, inject, input, output, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SignaturePadComponent } from '@ccwis/design/angular';
import { toProblem } from '../core/api/api';
import { CcwisApi } from '../core/api/ccwis-api';
import { FacilitatorAssignDialogComponent } from './facilitator-assign-dialog.component';

/**
 * Increment 147 (CJAMS supervisor step on a SAFE-C or MFIRA, video v1 @57m00s, @58m02s): the
 * supervisor chooses the Assessment Status (Accepted or Rejected; "Please select Assessment Status"
 * when none), may sign and comment, and gives the Supervisor Reviewed Date where the instrument asks
 * for it (MFIRA). Accepted approves the assessment; Rejected returns it to the worker.
 * Increment 201 (A-10): shared by the CPS case and the service case (`kind`).
 */
@Component({
  selector: 'ccwis-assessment-review',
  imports: [FormsModule, SignaturePadComponent, FacilitatorAssignDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="review" (ngSubmit)="submit()" novalidate [attr.aria-labelledby]="id + '-h'">
      <h4 class="h4" [id]="id + '-h'">Supervisor review</h4>
      @if (problem()) {
        <div class="ds-error" role="alert">
          <p><strong>Missing Information</strong></p>
          <p>{{ problem() }}</p>
        </div>
      }
      <fieldset class="radios" [attr.aria-describedby]="statusError() ? id + '-se' : null">
        <legend>Assessment Status <span class="ds-req">(required)</span></legend>
        <label class="check">
          <input type="radio" [name]="id + '-st'" value="accepted" [(ngModel)]="status" />
          Accepted
        </label>
        <label class="check">
          <input type="radio" [name]="id + '-st'" value="rejected" [(ngModel)]="status" />
          Rejected
        </label>
        @if (statusError()) {
          <p class="ds-error" [id]="id + '-se'">Please select Assessment Status</p>
        }
      </fieldset>
      <p class="sig-label">Supervisor Signature</p>
      <ds-signature-pad
        [label]="'Supervisor Signature drawing area'"
        [width]="360"
        [height]="110"
        (drawn)="signature = $event"
      />
      <div class="ds-field">
        <label [for]="id + '-c'">Supervisor Comments</label>
        <textarea
          [id]="id + '-c'"
          name="comments"
          rows="3"
          maxlength="4000"
          [(ngModel)]="comments"
        ></textarea>
      </div>
      @if (reviewedDate()) {
        <div class="ds-field">
          <label [for]="id + '-d'">Supervisor Reviewed Date <span class="ds-req">(required)</span></label>
          <input
            type="date"
            [id]="id + '-d'"
            name="reviewedOn"
            [(ngModel)]="reviewedOn"
            [attr.aria-invalid]="dateError()"
            [attr.aria-describedby]="dateError() ? id + '-de' : null"
          />
          @if (dateError()) {
            <p class="ds-error" [id]="id + '-de'">Please select Supervisor Reviewed Date</p>
          }
        </div>
      }
      <button type="submit" class="ds-btn primary" [disabled]="busy()">Submission</button>
    </form>
    <!-- Increment 209 (Q3): "Assign to Facilitator" after an accepted meeting referral. -->
    <ccwis-facilitator-assign-dialog [assessmentId]="assessmentId()" (closed)="assigned($event)" />
  `,
  styles: `
    .review {
      border-left: 4px solid var(--primary);
      padding: 0.25rem 0 0.25rem 0.75rem;
      margin: 0.5rem 0;
    }
    .radios {
      border: 0;
      padding: 0;
      margin: 0 0 0.75rem;
    }
    .check {
      display: flex;
      gap: 0.5rem;
      align-items: center;
    }
    .sig-label {
      font-weight: 600;
      margin: 0.25rem 0;
    }
  `,
})
export class AssessmentReviewComponent {
  private readonly api = inject(CcwisApi);
  /** Increment 201: which case's route records the review. */
  readonly kind = input<'cps' | 'service'>('cps');
  readonly caseId = input('');
  readonly assessmentId = input.required<string>();
  readonly reviewedDate = input(false);
  readonly done = output<string>();

  protected readonly id = `rv${Math.random().toString(36).slice(2, 8)}`;
  protected status: 'accepted' | 'rejected' | '' = '';
  protected comments = '';
  protected reviewedOn = '';
  protected signature: string | null = null;
  protected readonly problem = signal('');
  protected readonly statusError = signal(false);
  protected readonly dateError = signal(false);
  protected readonly busy = signal(false);
  private readonly facilitator = viewChild.required(FacilitatorAssignDialogComponent);

  protected assigned(name: string | null): void {
    this.done.emit(name ? `Assessment accepted. Assigned to ${name}.` : 'Assessment accepted.');
  }

  protected async submit(): Promise<void> {
    this.statusError.set(!this.status);
    this.dateError.set(this.reviewedDate() && this.status === 'accepted' && !this.reviewedOn);
    if (this.statusError() || this.dateError()) {
      this.problem.set(
        'The following sections are Incomplete. Please fill all the required fields before submitting for approval. Please Enter All Required Fields',
      );
      return;
    }
    this.problem.set('');
    this.busy.set(true);
    try {
      const body = {
        status: this.status,
        ...(this.comments ? { comments: this.comments } : {}),
        ...(this.signature ? { signature: this.signature } : {}),
        ...(this.reviewedOn ? { reviewedOn: this.reviewedOn } : {}),
      };
      const path = `assessments/${this.assessmentId()}/review`;
      const out = (
        this.kind() === 'service'
          ? await this.api.casework(path, body)
          : await this.api.caseCommand(this.caseId(), path, body)
      ) as { assign?: { responsibility: string } } | null;
      // Increment 209 (Q3): the server says when accepting assigns someone (the facilitator).
      if (out?.assign) return void (await this.facilitator().open());
      this.done.emit(
        this.status === 'accepted' ? 'Assessment accepted.' : 'Assessment rejected and returned.',
      );
    } catch (err) {
      const p = toProblem(err);
      this.problem.set([p.message, ...p.details.map((d) => d.message)].join(' '));
    } finally {
      this.busy.set(false);
    }
  }
}
