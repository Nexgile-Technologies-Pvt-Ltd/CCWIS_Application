import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IconComponent } from '@ccwis/design/angular';
import { toProblem } from '../../core/api/api';
import { CcwisApi } from '../../core/api/ccwis-api';
import { SessionService } from '../../core/session/session.service';

/** A request waiting for the supervisor (id and version for the decision, who sent it). */
export interface GapPendingDecision {
  readonly id: string;
  readonly version: number;
  readonly submittedBy: string;
}

/**
 * The supervisor's decision on a guardianship planning step, as the application, agreement and rate
 * steps show it: Approved or Denied (a reason is required to deny) and Submit, sent through the
 * approval inbox's decision (the server checks who may decide). Shown only to a supervisor who may
 * decide and did not send the request. Found by the guardianship live walk: the disclosure step had
 * no decision box.
 */
@Component({
  selector: 'ccwis-gap-step-decision',
  imports: [FormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (canDecide()) {
      <form class="ds-form-group print-hide" (ngSubmit)="decide()" [attr.aria-labelledby]="id + '-h'">
        <h3 class="h3" [id]="id + '-h'"><ds-icon name="verified" [size]="20" />Approval status</h3>
        @if (problem()) {
          <p class="ds-error" role="alert">{{ problem() }}</p>
        }
        <fieldset class="ds-field">
          <legend>Decision <span class="ds-req">(required)</span></legend>
          <div class="checks">
            <label class="ds-check"
              ><input type="radio" [name]="id + '-verdict'" value="approve" [(ngModel)]="verdict" />
              Approved</label
            >
            <label class="ds-check"
              ><input type="radio" [name]="id + '-verdict'" value="return" [(ngModel)]="verdict" />
              Denied</label
            >
          </div>
        </fieldset>
        <div class="ds-field">
          <label [for]="id + '-note'"
            >Reason
            @if (verdict === 'return') {
              <span class="ds-req">(required)</span>
            }
          </label>
          <textarea
            [id]="id + '-note'"
            [name]="id + '-note'"
            rows="3"
            maxlength="2000"
            [(ngModel)]="note"
          ></textarea>
        </div>
        <div class="actions">
          <button
            type="submit"
            class="ds-btn primary"
            [disabled]="busy() || !verdict || (verdict === 'return' && !note.trim())"
          >
            Submit
          </button>
        </div>
      </form>
    }
  `,
  styles: `
    .checks {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-3);
    }
    .actions {
      display: flex;
      justify-content: flex-end;
    }
  `,
})
export class GapStepDecisionComponent {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  readonly pending = input<GapPendingDecision | null | undefined>(null);
  /** What is decided, for the messages ("Disclosure checklist approved."). */
  readonly what = input.required<string>();
  /** The element id prefix (one decision box per step). */
  readonly key = input('gap-dec');
  readonly decided = output<string>();

  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  protected verdict: 'approve' | 'return' | '' = '';
  protected note = '';

  protected get id(): string {
    return this.key();
  }

  protected readonly canDecide = computed(() => {
    const p = this.pending();
    return (
      !!p &&
      p.submittedBy !== this.session.session()?.userId &&
      this.session.can('workflow.approval.decide', 'use') &&
      this.session.can('casework.case.approve', 'use')
    );
  });

  protected async decide(): Promise<void> {
    const p = this.pending();
    if (!p || !this.verdict) return;
    if (this.verdict === 'return' && !this.note.trim()) {
      this.problem.set('Give the reason for the denial.');
      return;
    }
    this.busy.set(true);
    this.problem.set('');
    try {
      await this.api.decideApproval(p, this.verdict, this.note.trim() || undefined);
      const approved = this.verdict === 'approve';
      this.verdict = '';
      this.note = '';
      this.decided.emit(
        approved ? `${this.what()} approved.` : `${this.what()} denied. It goes back to the worker.`,
      );
    } catch (err) {
      const p = toProblem(err);
      this.problem.set([p.message, ...p.details.map((d) => d.message)].join(' '));
    } finally {
      this.busy.set(false);
    }
  }
}
