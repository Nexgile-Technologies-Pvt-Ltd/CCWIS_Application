import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent, ConfirmDialogComponent } from '@ccwis/design/angular';
import { CcwisApi, type CaseView } from '../../core/api/ccwis-api';
import { toProblem } from '../../core/api/api';

/**
 * CJAMS overdue reason pop-up (increment 100; FD 01 CPS IR "Overdue Reason"): when the face-to-face
 * contact is late and no reason has been sent, opening the case asks the worker for one, which goes
 * to the supervisor. It can be skipped a configured number of times (CJAMS 3); after that the case
 * shows that the reason is required, and the dialog can still be closed (it never traps the user).
 */
@Component({
  selector: 'ccwis-overdue-prompt',
  imports: [FormsModule, AlertComponent, ConfirmDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let p = case().overduePrompt;
    @if (p?.due) {
      <ds-alert type="warning" heading="The face-to-face contact is late">
        <p>
          Give the reason for the late or missed contact; it goes to your supervisor.
          {{
            p!.skipsLeft > 0
              ? 'You can skip this ' + p!.skipsLeft + ' more time(s).'
              : 'It can no longer be skipped.'
          }}
        </p>
        <button type="button" class="ds-btn small" (click)="ask()">Give the overdue reason</button>
      </ds-alert>
    }
    <ds-confirm-dialog
      heading="Overdue reason"
      confirmLabel="Send to your supervisor"
      (confirmed)="send()"
      (cancelled)="skip()"
    >
      <p>The face-to-face contact with the alleged victim is late. Why?</p>
      @if (problem(); as e) {
        <p class="ds-error" role="alert">{{ e }}</p>
      }
      <label for="od-note">Reason <span class="ds-req">(required)</span></label>
      <textarea id="od-note" rows="3" [(ngModel)]="note"></textarea>
    </ds-confirm-dialog>
  `,
  styles: `
    textarea {
      width: 100%;
      font: inherit;
      padding: 0.5rem;
      border: 1px solid var(--text);
      border-radius: var(--radius);
      background: var(--bg);
      color: var(--text);
    }
  `,
})
export class OverduePromptComponent {
  private readonly api = inject(CcwisApi);
  private readonly dialog = viewChild.required(ConfirmDialogComponent);
  readonly case = input.required<CaseView>();
  readonly changed = output<string>();

  protected readonly problem = signal('');
  protected note = '';
  private shownFor = '';

  constructor() {
    // Opens once when the case is opened while the reason is due.
    effect(() => {
      const c = this.case();
      if (c.overduePrompt?.due && this.shownFor !== c.id) {
        this.shownFor = c.id;
        queueMicrotask(() => this.ask());
      }
    });
  }

  protected ask(): void {
    this.problem.set('');
    this.dialog().open();
  }

  protected async send(): Promise<void> {
    if (this.note.trim().length < 5) {
      this.problem.set('Give the reason (at least 5 characters).');
      this.dialog().open();
      return;
    }
    try {
      await this.api.caseCommand(this.case().id, 'requests', {
        kind: 'overdue-reason',
        note: this.note.trim(),
      });
      this.note = '';
      this.changed.emit('Overdue reason sent to your supervisor.');
    } catch (err) {
      this.problem.set(toProblem(err).message);
      this.dialog().open();
    }
  }

  protected async skip(): Promise<void> {
    if ((this.case().overduePrompt?.skipsLeft ?? 0) <= 0) return;
    try {
      await this.api.caseCommand(this.case().id, 'overdue-prompt/skip', {});
      this.changed.emit('Skipped for now.');
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }
}
