import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { type GridState, IconComponent, shortDateTime, StatusChipComponent } from '@ccwis/design/angular';
import { CcwisApi, type RemovalView } from '../../core/api/ccwis-api';
import type { ApprovalTrailRow } from '../../core/api/approval-trail-types';
import { toProblem } from '../../core/api/api';
import { ApprovalTrailGridComponent } from '../../shared/approval-trail.component';
import { CodeLabels, statusOf } from '../../shared/labels';

/**
 * Increment 242 (spec part B, B4; OOH-24): the supervisor's review of a removal, on the removal.
 *
 * - **Removal Status Review**: the removal's status and, while it waits for a decision, who sent it
 *   and when, with APPROVE and REJECT. REJECT needs a comment (the server refuses a return without
 *   one too) and returns the removal to the worker. Approval shows "Child removal approved
 *   successfully" (code table `removal-form-text`, key `approved`).
 * - **Removal History**: the removal's approval trail (231's grid; `casework.removal` subject).
 *
 * The decision goes through the one approval queue (`work/approvals/:id/decide`, If-Match with the
 * request's version), so the after-hours rule, self-approval and the approver's area still apply.
 */
@Component({
  selector: 'ccwis-removal-review',
  imports: [FormsModule, IconComponent, StatusChipComponent, ApprovalTrailGridComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let r = removal();
    <section class="review" [attr.aria-labelledby]="'rv-h-' + r.id">
      <h4 class="h4" [id]="'rv-h-' + r.id">Removal Status Review</h4>
      <p>
        <ds-status-chip [label]="r.statusLabel" [tone]="statusOf(r.status).tone" />
        @if (pending(); as p) {
          Sent by {{ p.requestedByName }} on {{ when(p.requestedAt) }}
          @if (p.justification) {
            · {{ p.justification }}
          }
        }
      </p>
      @if (pending(); as p) {
        @if (!rejecting()) {
          <div class="row">
            <button type="button" class="ds-btn primary" [disabled]="busy()" (click)="approve(p)">
              <ds-icon name="check" [size]="18" /> Approve
            </button>
            <button type="button" class="ds-btn" [disabled]="busy()" (click)="startReject()">
              <ds-icon name="undo" [size]="18" /> Reject
            </button>
          </div>
        } @else {
          <form class="sub" (ngSubmit)="reject(p)" novalidate>
            <fieldset>
              <legend>Reject the removal</legend>
              <div class="ds-field">
                <label [for]="'rv-c-' + r.id">Comment <span class="ds-req">(required)</span></label>
                <p class="ds-hint" [id]="'rv-ch-' + r.id">Say what the worker needs to change.</p>
                <textarea
                  [id]="'rv-c-' + r.id"
                  name="comment"
                  rows="3"
                  [attr.aria-describedby]="'rv-ch-' + r.id"
                  [attr.aria-invalid]="commentMissing() ? true : null"
                  [(ngModel)]="comment"
                ></textarea>
              </div>
              @if (commentMissing()) {
                <p class="ds-error" role="alert">{{ text('required-field') }}</p>
              }
              <div class="row">
                <button type="submit" class="ds-btn primary" [disabled]="busy()">Reject</button>
                <button type="button" class="ds-btn" (click)="rejecting.set(false)">Cancel</button>
              </div>
            </fieldset>
          </form>
        }
      }
      <p class="ds-error" role="alert">{{ error() }}</p>
      <h4 class="h4">Removal History</h4>
      <ccwis-approval-trail-grid
        [rows]="rows()"
        [state]="state()"
        [caption]="'Removal history of removal ' + r.episodeNo"
        emptyMessage="This removal has not been sent for approval yet."
      />
    </section>
  `,
  styleUrl: './removals-section.component.css',
})
export class RemovalReviewComponent {
  private readonly api = inject(CcwisApi);
  private readonly codes = inject(CodeLabels);
  readonly removal = input.required<RemovalView>();
  /** The decision was recorded: the message to show once the page has reloaded. */
  readonly decided = output<string>();

  protected readonly statusOf = statusOf;
  protected readonly when = shortDateTime;
  protected readonly rows = signal<readonly ApprovalTrailRow[]>([]);
  protected readonly state = signal<GridState>('loading');
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly rejecting = signal(false);
  protected readonly commentMissing = signal(false);
  protected comment = '';
  /** The request waiting for a decision, while the removal is with the supervisor. */
  protected readonly pending = computed(() =>
    this.removal().status === 'submitted'
      ? (this.rows().find((x) => x.kind === 'casework.removal' && x.status === 'pending') ?? null)
      : null,
  );

  constructor() {
    effect(() => {
      const id = this.removal().id;
      void this.load(id);
    });
  }

  protected text(key: string): string {
    return this.codes.label('removal-form-text', key);
  }

  protected startReject(): void {
    this.comment = '';
    this.commentMissing.set(false);
    this.rejecting.set(true);
    setTimeout(() => document.getElementById(`rv-c-${this.removal().id}`)?.focus());
  }

  protected approve(p: ApprovalTrailRow): Promise<void> {
    return this.decide(p, 'approve', undefined, this.text('approved'));
  }

  protected reject(p: ApprovalTrailRow): Promise<void> {
    if (!this.comment.trim()) {
      this.commentMissing.set(true);
      document.getElementById(`rv-c-${this.removal().id}`)?.focus();
      return Promise.resolve();
    }
    return this.decide(
      p,
      'return',
      this.comment.trim(),
      'Child removal rejected and returned to the worker.',
    );
  }

  private async decide(
    p: ApprovalTrailRow,
    decision: 'approve' | 'return',
    note: string | undefined,
    message: string,
  ): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      await this.api.decideApproval({ id: p.id, version: p.version ?? 1 }, decision, note);
      this.rejecting.set(false);
      this.decided.emit(message);
    } catch (err) {
      this.error.set(toProblem(err).message);
    } finally {
      this.busy.set(false);
    }
  }

  private async load(id: string): Promise<void> {
    this.state.set('loading');
    try {
      this.rows.set(await this.api.approvalTrail('casework.removal', id));
      this.state.set('ready');
    } catch {
      this.state.set('error');
    }
  }
}
