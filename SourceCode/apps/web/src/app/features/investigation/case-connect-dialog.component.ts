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
import { Router } from '@angular/router';
import { IconComponent } from '@ccwis/design/angular';
import { CaseConnectFamilyGridComponent } from './case-connect-family-grid.component';
import { CcwisApi, type CaseConnectResult, type CaseConnectStatus } from '../../core/api/ccwis-api';
import { toProblem } from '../../core/api/api';

type Step = 'request' | 'decide' | 'done';
const NEW_CASE = 'new';

/**
 * Increment 225 (OOH-D-1, 2, 5; Q-10): Case Connect from a CPS case.
 * - The worker: "Service Case - Connect": no service case is connected; Yes, send for approval.
 * - The supervisor (from the Case connect review, or the case header): create a new service case or
 *   use one of the family's open cases; Finish approves the request.
 * - Then the new or connected case number and "Yes, go and assign"; Assign later keeps the case
 *   with the supervisor (it stays on their dashboard). Increment 246 (out-of-home part B, B1):
 *   "Yes, go and assign" goes to the ASSIGN SERVICE CASE tab of the assign inbox, where ASSIGN
 *   opens Route Service Case.
 */
@Component({
  selector: 'ccwis-case-connect-dialog',
  imports: [FormsModule, IconComponent, CaseConnectFamilyGridComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog
      #dialog
      aria-labelledby="cc-h"
      aria-describedby="cc-body"
      (cancel)="escape($event)"
      (close)="opened.set(false)"
    >
      <h2 id="cc-h"><ds-icon name="link" [size]="20" /> Service Case - Connect</h2>
      <div id="cc-body">
        @if (!status() && !problem()) {
          <p role="status">Loading…</p>
        }
        @if (status(); as s) {
          @switch (step()) {
            @case ('request') {
              <p>
                There is no currently connected service case. Would you like to request one? This will send a
                request to the supervisor for approval.
              </p>
              @if (!s.unsafeAssessment) {
                <p class="note" [class.blocked]="s.blocking">
                  <ds-icon [name]="s.blocking ? 'error' : 'info'" [size]="18" />
                  @if (s.blocking) {
                    Case Connect needs a safety assessment with the outcome Child Unsafe, accepted by the
                    supervisor. None is recorded on this case yet.
                  } @else {
                    No safety assessment with the outcome Child Unsafe has been accepted on this case. You can
                    still ask for a service case for services alone.
                  }
                </p>
              }
              <div class="ds-field">
                <label for="cc-note">Note to your supervisor (optional)</label>
                <textarea id="cc-note" rows="3" maxlength="4000" [(ngModel)]="note"></textarea>
              </div>
            }
            @case ('decide') {
              <p>
                The caseworker asks for a service case for this CPS case.
                @if (s.request?.note) {
                  <br /><span class="ds-muted">“{{ s.request?.note }}”</span>
                }
              </p>
              <!-- Demo validation (video 15, B1): the two choices with their help texts; Re-use
                   shows the family's open cases in a grid and needs a row. -->
              <fieldset>
                <legend>Connect to <span class="ds-req">(required)</span></legend>
                <label class="choice">
                  <input type="radio" name="cc-mode" value="new" [(ngModel)]="mode" />
                  Create a new service case
                </label>
                <p class="help">
                  It creates a new service case, with household members, In-home &amp; OOH placements and
                  other services to a family.
                </p>
                <label class="choice">
                  <input
                    type="radio"
                    name="cc-mode"
                    value="reuse"
                    [(ngModel)]="mode"
                    [disabled]="!s.familyCases.length"
                  />
                  Re-use
                </label>
                <p class="help">
                  It re-activates existing service case for continue providing services to a family.
                  @if (!s.familyCases.length) {
                    This family has no open service case.
                  }
                </p>
                @if (mode === 'reuse' && s.familyCases.length) {
                  <ccwis-case-connect-family-grid
                    [cases]="s.familyCases"
                    [none]="newCase"
                    [(target)]="target"
                  />
                }
              </fieldset>
              @if (!s.unsafeAssessment) {
                <p class="note" [class.blocked]="s.blocking">
                  <ds-icon [name]="s.blocking ? 'error' : 'info'" [size]="18" />
                  No safety assessment with the outcome Child Unsafe has been accepted on this case.
                </p>
              }
            }
            @case ('done') {
              @if (result(); as r) {
                <p role="status">
                  <strong
                    >{{ r.created ? 'Service case created' : 'Service case connected' }}:
                    {{ r.caseNumber }}</strong
                  >
                </p>
                @if (r.awaitingAssignment) {
                  <p>
                    Connected service case created. Would you like to navigate to Assign Service Case Inbox?
                  </p>
                } @else {
                  <p>The case keeps its current worker.</p>
                }
              }
            }
          }
        }
        @if (problem(); as p) {
          <p class="ds-error" role="alert">{{ p }}</p>
        }
      </div>
      <div class="actions">
        @switch (step()) {
          @case ('request') {
            <button type="button" class="ds-btn" [disabled]="busy()" (click)="close()">
              <ds-icon name="close" [size]="18" /> Cancel
            </button>
            <button
              type="button"
              class="ds-btn primary"
              [disabled]="busy() || !status() || (status()?.blocking && !status()?.unsafeAssessment)"
              (click)="send()"
            >
              <ds-icon name="send" [size]="18" /> Yes, send for approval
            </button>
          }
          @case ('decide') {
            <button type="button" class="ds-btn" [disabled]="busy()" (click)="close()">
              <ds-icon name="close" [size]="18" /> Cancel
            </button>
            <button
              type="button"
              class="ds-btn primary"
              [disabled]="busy() || !status()?.request || (mode === 'reuse' && target === newCase)"
              (click)="finish()"
            >
              <ds-icon name="check" [size]="18" /> Finish
            </button>
          }
          @case ('done') {
            @if (result()?.awaitingAssignment) {
              <button type="button" class="ds-btn" (click)="later()">
                <ds-icon name="schedule" [size]="18" /> Assign later
              </button>
              <button type="button" class="ds-btn primary" (click)="goAssign()">
                <ds-icon name="group_add" [size]="18" /> Yes, go and assign
              </button>
            } @else {
              <button type="button" class="ds-btn" (click)="later()">
                <ds-icon name="close" [size]="18" /> Close
              </button>
              <button type="button" class="ds-btn primary" (click)="openCase()">
                <ds-icon name="support" [size]="18" /> Open the service case
              </button>
            }
          }
        }
      </div>
    </dialog>
  `,
  styles: `
    dialog {
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--bg);
      color: var(--text);
      padding: 1.25rem;
      width: min(36rem, calc(100vw - 2rem));
    }
    dialog::backdrop {
      background: var(--backdrop, rgb(0 0 0 / 0.45));
    }
    h2 {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      margin: 0 0 0.75rem;
      font-size: 1.25rem;
    }
    fieldset {
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 0.75rem;
      margin: 0 0 0.75rem;
    }
    .choice {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.25rem 0;
    }
    .help {
      margin: 0 0 0.5rem 1.75rem;
      font-size: 0.9rem;
      color: var(--muted);
    }
    .note {
      display: flex;
      align-items: flex-start;
      gap: 0.5rem;
      padding: 0.5rem 0.75rem;
      border-radius: var(--radius);
      background: var(--info-subtle);
      border: 1px solid var(--border);
    }
    .note.blocked {
      border-color: var(--error);
      background: var(--error-subtle);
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
      justify-content: flex-end;
      gap: 0.5rem;
      margin-top: 1rem;
    }
  `,
})
export class CaseConnectDialogComponent {
  private readonly api = inject(CcwisApi);
  private readonly router = inject(Router);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  /** The message for the page: request sent, case assigned, or the case waits to be assigned. */
  readonly done = output<string>();
  /** The request or the decision changed the case (the page reloads it). */
  readonly changed = output<void>();

  protected readonly opened = signal(false);
  protected readonly step = signal<Step>('request');
  protected readonly status = signal<CaseConnectStatus | null>(null);
  protected readonly result = signal<CaseConnectResult | null>(null);
  protected readonly problem = signal('');
  protected readonly busy = signal(false);
  protected readonly newCase = NEW_CASE;
  protected note = '';
  /** B1: "Create a new service case" or "Re-use" (then `target` is the chosen family case). */
  protected mode: 'new' | 'reuse' = 'new';
  protected target = NEW_CASE;
  private caseId = '';
  private requestId = '';

  /** The worker asks for a service case. */
  openRequest(caseId: string): Promise<void> {
    return this.start('request', caseId);
  }

  /** The supervisor decides the waiting request (its id from the review link, or the case's own). */
  openDecision(caseId: string, requestId?: string): Promise<void> {
    this.requestId = requestId ?? '';
    return this.start('decide', caseId);
  }

  private async start(step: Step, caseId: string): Promise<void> {
    this.caseId = caseId;
    this.step.set(step);
    this.status.set(null);
    this.result.set(null);
    this.problem.set('');
    this.note = '';
    this.mode = 'new';
    this.target = NEW_CASE;
    if (!this.dialog().nativeElement.open) this.dialog().nativeElement.showModal();
    this.opened.set(true);
    try {
      const s = await this.api.caseConnectStatus(caseId);
      this.status.set(s);
      if (step === 'decide') {
        if (!s.request) this.problem.set('No Case Connect request is waiting for a decision.');
        else {
          this.requestId = s.request.id;
          this.target = s.request.existingCaseId ?? NEW_CASE;
          this.mode = this.target === NEW_CASE ? 'new' : 'reuse';
        }
      }
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }

  /** Esc: while busy nothing; once decided, as Assign later (the case waits with the supervisor). */
  protected escape(event: Event): void {
    if (this.busy()) {
      event.preventDefault();
      return;
    }
    if (this.step() === 'done') {
      event.preventDefault();
      this.later();
    }
  }

  protected async send(): Promise<void> {
    await this.work(async () => {
      await this.api.caseCommand(this.caseId, 'requests', {
        kind: 'service-connection',
        note: this.note.trim(),
      });
      this.close();
      this.changed.emit();
      this.done.emit('Request to open a service case sent to your supervisor.');
    });
  }

  protected async finish(): Promise<void> {
    await this.work(async () => {
      const r = await this.api.caseConnect(this.caseId, this.requestId, {
        existingCaseId: this.mode === 'reuse' && this.target !== NEW_CASE ? this.target : null,
      });
      this.result.set(r);
      this.step.set('done');
      this.changed.emit();
    });
  }

  protected goAssign(): void {
    const r = this.result();
    if (!r) return;
    this.close();
    void this.router.navigate(['/app/home'], { queryParams: { inbox: 'service' } });
  }

  /** Assign later (or Close): the new case waits with the supervisor (their dashboard lists it). */
  protected later(): void {
    const r = this.result();
    this.close();
    if (r)
      this.done.emit(
        r.awaitingAssignment
          ? `Service case ${r.caseNumber} connected. Until it is assigned to a worker, it stays with you on your dashboard.`
          : `Service case ${r.caseNumber} connected.`,
      );
  }

  protected openCase(): void {
    const r = this.result();
    this.close();
    if (r) void this.router.navigate(['/app/casework/cases', r.serviceCaseId]);
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }

  private async work(fn: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.problem.set('');
    try {
      await fn();
    } catch (err) {
      this.problem.set(toProblem(err).message);
    } finally {
      this.busy.set(false);
    }
  }
}
