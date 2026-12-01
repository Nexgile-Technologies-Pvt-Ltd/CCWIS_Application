import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent } from '@ccwis/design/angular';
import { type ApprovalRow, CcwisApi } from '../../core/api/ccwis-api';
import { toProblem } from '../../core/api/api';
import { ApprovalTrailComponent } from '../../shared/approval-trail.component';
import { CodeLabels } from '../../shared/labels';
import { placementProblemLines } from '../casework/placement-entry';
import { type PlacementReviewView, REVIEW_CODES, reviewFields, reviewProblem } from './placement-review';
import { decisionToast, returnLabel } from './approval-decision';

/** Increment 249: the placement's words when the tenant has no `work.approval-decisions` (B6). */
const PLACEMENT_WORDING = {
  returnLabel: 'Return to worker',
  returnedWord: 'Returned to worker',
  approvedMessage: '',
  returnedMessage: '',
};

/**
 * Increment 243 (spec part A OOH-31; spec part B, B6 "Supervisor review"): "Placement review" from
 * the approval queue. The dialog shows the B6 review fields of the placement (or of its pending
 * exit, change or void), the approval trail (231), the decision Approve (pre-selected) or Return to
 * worker, and Supervisor Comment/Reason (required), then Submit. The decision goes through the
 * approval queue as every other one, so the server still checks who may decide (PR3) and the
 * placement's own approval rules (capacity, overlap, ICPC).
 */
@Component({
  selector: 'ccwis-placement-review',
  imports: [FormsModule, AlertComponent, ApprovalTrailComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dialog aria-labelledby="pr-h" (cancel)="close()">
      <h2 id="pr-h">Placement review{{ view()?.childName ? ': ' + view()!.childName : '' }}</h2>
      <div aria-live="polite">
        @if (lines().length) {
          <ds-alert type="error" heading="That did not work">
            @for (l of lines(); track l) {
              <p>{{ l }}</p>
            }
          </ds-alert>
        }
      </div>
      @if (view(); as v) {
        <dl class="ds-dl review">
          @for (f of fields(); track f[0]) {
            <dt>{{ f[0] }}</dt>
            <dd>{{ f[1] }}</dd>
          }
        </dl>
        <ccwis-approval-trail
          subjectType="casework.placement"
          [subjectId]="v.id"
          [caption]="'Approval trail of the placement with ' + v.provider.name"
        />
        <form (ngSubmit)="submit()" novalidate>
          <fieldset class="decision">
            <legend>Decision <span class="ds-req">(required)</span></legend>
            <label class="ds-check"
              ><input type="radio" name="decision" value="approve" [(ngModel)]="decision" /> Approve</label
            >
            <label class="ds-check"
              ><input type="radio" name="decision" value="return" [(ngModel)]="decision" />
              {{ returnText() }}</label
            >
          </fieldset>
          <label for="pr-note">Supervisor comment/reason <span class="ds-req">(required)</span></label>
          <textarea
            id="pr-note"
            name="note"
            rows="3"
            [attr.aria-invalid]="noteMissing() || null"
            [(ngModel)]="note"
          ></textarea>
          <div class="actions">
            <button type="button" class="ds-btn" (click)="close()">Cancel</button>
            <button type="submit" class="ds-btn primary" [disabled]="busy()">Submit</button>
          </div>
        </form>
      } @else if (!lines().length) {
        <p class="ds-muted" role="status">Loading the placement…</p>
      } @else {
        <div class="actions"><button type="button" class="ds-btn" (click)="close()">Close</button></div>
      }
    </dialog>
  `,
  styles: `
    dialog {
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--bg);
      color: var(--text);
      padding: 1.25rem;
      width: min(48rem, calc(100vw - 2rem));
      max-height: calc(100vh - 2rem);
      overflow: auto;
    }
    dialog::backdrop {
      background: var(--backdrop, rgb(0 0 0 / 0.45));
    }
    h2 {
      margin-top: 0;
      font-size: 1.25rem;
    }
    .review {
      margin-bottom: 1rem;
    }
    .decision {
      border: 0;
      padding: 0;
      margin: 0.75rem 0;
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem 1.25rem;
    }
    .decision legend {
      font-weight: 600;
      padding: 0;
    }
    textarea {
      width: 100%;
      font: inherit;
      padding: 0.5rem;
      border: 1px solid var(--text);
      border-radius: var(--radius);
      background: var(--bg);
      color: var(--text);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      margin-top: 1rem;
    }
  `,
})
export class PlacementReviewComponent {
  private readonly api = inject(CcwisApi);
  private readonly codes = inject(CodeLabels);
  /** The decision was sent: the notice to show on the queue. */
  readonly decided = output<string>();

  protected readonly view = signal<PlacementReviewView | null>(null);
  protected readonly fields = signal<[string, string][]>([]);
  protected readonly lines = signal<string[]>([]);
  protected readonly busy = signal(false);
  protected readonly noteMissing = signal(false);
  /** Increment 249: the return's name from the kind's wording ("Return to worker", B6). */
  protected readonly returnText = signal(PLACEMENT_WORDING.returnLabel);
  protected decision: 'approve' | 'return' = 'approve';
  protected note = '';
  private row: ApprovalRow | null = null;
  private opener: HTMLElement | null = null;
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  /** Opens the review of the approval item; Approve is pre-selected unless the row asked to return. */
  async open(row: ApprovalRow, decision: 'approve' | 'return' = 'approve'): Promise<void> {
    this.row = row;
    this.returnText.set(returnLabel({ title: row.title, wording: row.wording ?? PLACEMENT_WORDING }));
    this.decision = decision;
    this.note = '';
    this.noteMissing.set(false);
    this.lines.set([]);
    this.view.set(null);
    this.opener = document.activeElement as HTMLElement | null;
    this.dialog().nativeElement.showModal();
    try {
      await this.codes.load(...REVIEW_CODES).catch(() => undefined);
      const v = await this.api.caseworkGet<PlacementReviewView>(`placements/${row.subjectId}/review`);
      this.fields.set(reviewFields(v, (t, k) => this.codes.label(t, k)));
      this.view.set(v);
    } catch (err) {
      this.lines.set(placementProblemLines(toProblem(err)));
    }
  }

  protected async submit(): Promise<void> {
    const problem = reviewProblem(this.note);
    this.noteMissing.set(!!problem);
    this.lines.set(problem ? [problem] : []);
    if (problem || !this.row) {
      document.getElementById('pr-note')?.focus();
      return;
    }
    this.busy.set(true);
    try {
      await this.api.decideApproval(this.row, this.decision, this.note.trim());
      // Increment 249: the toast from the kind's wording (work.approval-decisions).
      const toast = decisionToast(
        { title: this.row.title, wording: this.row.wording ?? PLACEMENT_WORDING },
        this.decision,
      );
      this.close();
      this.decided.emit(toast);
    } catch (err) {
      this.lines.set(placementProblemLines(toProblem(err)));
    } finally {
      this.busy.set(false);
    }
  }

  protected close(): void {
    const d = this.dialog().nativeElement;
    if (d.open) d.close();
    this.opener?.focus();
  }
}
