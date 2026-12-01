import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IconComponent, shortDate } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { toProblem } from '../../core/api/api';
import { agencyToday } from '../../core/session/session.service';
import type { CourtView } from './court-types';

/** Increment 241: the message after a court case number is saved. */
export const COURT_CASE_SAVED = 'Court case number saved successfully';

/**
 * Increment 241 (OOH-12; spec part B §B2 "Court case numbers dialog"): the court case number a
 * court gave each client, recorded once (not per hearing): Client, Court case number, Start Date
 * and End Date, with SAVE and CLOSE. The numbers already recorded are listed above the form. A
 * native modal dialog: focus stays inside and Esc closes it.
 */
@Component({
  selector: 'ccwis-court-case-dialog',
  imports: [FormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let c = court();
    <dialog #dialog aria-labelledby="cc-dialog-h">
      <h2 id="cc-dialog-h">Court case numbers</h2>
      @if (c.courtCases?.length) {
        <table class="cc-table">
          <caption class="sr-only">
            Court case numbers recorded
          </caption>
          <thead>
            <tr>
              <th scope="col">Client</th>
              <th scope="col">Court case number</th>
              <th scope="col">Start date</th>
              <th scope="col">End date</th>
            </tr>
          </thead>
          <tbody>
            @for (x of c.courtCases; track x.id) {
              <tr>
                <td>{{ x.clientName }}</td>
                <td>{{ x.courtCaseNumber }}</td>
                <td>{{ date(x.startOn) }}</td>
                <td>{{ x.endOn ? date(x.endOn) : '—' }}</td>
              </tr>
            }
          </tbody>
        </table>
      } @else {
        <p class="ds-muted">No court case numbers recorded yet.</p>
      }
      @if (problem(); as p) {
        <p class="ds-error" role="alert">{{ p }}</p>
      }
      <form (ngSubmit)="save()">
        <div class="ds-field">
          <label for="cc-client">Client <span class="ds-req">(required)</span></label>
          <select id="cc-client" name="client" [(ngModel)]="f.clientPersonId">
            <option value="">Choose a client…</option>
            @for (m of c.members ?? []; track m.id) {
              <option [value]="m.id">{{ m.name }}</option>
            }
          </select>
        </div>
        <div class="ds-field">
          <label for="cc-number">Court case number <span class="ds-req">(required)</span></label>
          <input id="cc-number" name="number" maxlength="60" [(ngModel)]="f.courtCaseNumber" />
        </div>
        <div class="cc-row">
          <div class="ds-field">
            <label for="cc-start">Start date <span class="ds-req">(required)</span></label>
            <input id="cc-start" type="date" name="start" [(ngModel)]="f.startOn" />
          </div>
          <div class="ds-field">
            <label for="cc-end">End date</label>
            <input id="cc-end" type="date" name="end" [(ngModel)]="f.endOn" />
          </div>
        </div>
        <div class="cc-actions">
          <button type="button" class="ds-btn" (click)="close()">
            <ds-icon name="close" [size]="18" /> Close
          </button>
          <button
            type="submit"
            class="ds-btn primary"
            [disabled]="busy() || !f.clientPersonId || !f.courtCaseNumber.trim() || !f.startOn"
          >
            <ds-icon name="check" [size]="18" /> Save
          </button>
        </div>
      </form>
    </dialog>
  `,
  styles: `
    dialog {
      border: 1px solid var(--border);
      border-radius: var(--radius, 8px);
      background: var(--bg);
      color: var(--text);
      padding: 1.25rem;
      width: min(40rem, calc(100vw - 2rem));
    }
    dialog::backdrop {
      background: var(--backdrop, rgb(0 0 0 / 0.45));
    }
    h2 {
      margin-top: 0;
      font-size: 1.25rem;
    }
    .cc-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 1rem;
    }
    .cc-table th,
    .cc-table td {
      text-align: left;
      padding: 0.35rem 0.5rem;
      border-bottom: 1px solid var(--border);
      overflow-wrap: anywhere;
    }
    .cc-row,
    .cc-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    .cc-actions {
      margin-top: 1rem;
      justify-content: flex-end;
    }
  `,
})
export class CourtCaseDialogComponent {
  private readonly api = inject(CcwisApi);
  readonly court = input.required<CourtView>();
  readonly saved = output<string>();
  protected readonly problem = signal('');
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  protected f = this.blank();
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  open(): void {
    this.f = this.blank();
    this.problem.set('');
    this.dialog().nativeElement.showModal();
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }

  protected async save(): Promise<void> {
    this.problem.set('');
    this.busy.set(true);
    try {
      await this.api.courtPost(`cases/${this.court().caseId}/court-cases`, {
        clientPersonId: this.f.clientPersonId,
        courtCaseNumber: this.f.courtCaseNumber.trim(),
        startOn: this.f.startOn,
        ...(this.f.endOn ? { endOn: this.f.endOn } : {}),
      });
      this.f = this.blank();
      this.saved.emit(COURT_CASE_SAVED);
    } catch (err) {
      const p = toProblem(err);
      this.problem.set([p.message, ...p.details.map((d) => d.message)].join(' '));
    } finally {
      this.busy.set(false);
    }
  }

  private blank() {
    return { clientPersonId: '', courtCaseNumber: '', startOn: agencyToday(), endOn: '' };
  }
}
