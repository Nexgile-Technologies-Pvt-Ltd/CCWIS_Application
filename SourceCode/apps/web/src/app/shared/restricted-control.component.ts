import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent, IconComponent } from '@ccwis/design/angular';
import { CcwisApi } from '../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../core/api/api';
import { SessionService } from '../core/session/session.service';

/**
 * Increment 138 (F2-b, product owner 2026-10-31: supervisors mark and lift "restricted"): the
 * supervisor's control on a report and on the cases opened from it. A restricted record is seen
 * only by the people on it, report deciders and holders of case.restricted.read. A reason is
 * required and the change is audited (POST /intake/reports/:id/restricted).
 */
@Component({
  selector: 'ccwis-restricted-control',
  imports: [FormsModule, AlertComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Open, the form takes its own row under the header buttons instead of stretching them.
  host: { '[class.open]': 'open()' },
  template: `
    @if (canChange()) {
      @if (!open()) {
        <button type="button" class="ds-btn no-print" (click)="open.set(true)">
          <ds-icon [name]="restricted() ? 'lock_open' : 'lock'" [size]="18" />
          {{ restricted() ? 'Lift the restriction' : 'Mark restricted' }}
        </button>
      } @else {
        <form class="restrict" (ngSubmit)="save()" [attr.aria-label]="label()">
          <label for="restrict-reason"
            >Why {{ restricted() ? 'lift the restriction' : 'restrict this record' }}
            <span class="ds-req">(required)</span></label
          >
          <textarea
            id="restrict-reason"
            name="reason"
            rows="2"
            [(ngModel)]="reason"
            maxlength="2000"
          ></textarea>
          @if (problem(); as p) {
            <ds-alert type="error" [reference]="p.reference">{{ p.message }}</ds-alert>
          }
          <div class="buttons">
            <button type="submit" class="ds-btn primary" [disabled]="busy() || reason.trim().length < 5">
              {{ restricted() ? 'Lift the restriction' : 'Restrict' }}
            </button>
            <button type="button" class="ds-btn" (click)="open.set(false)">Cancel</button>
          </div>
        </form>
      }
    }
  `,
  styles: `
    :host(.open) {
      flex-basis: 100%;
      order: 1;
      display: flex;
      justify-content: flex-end;
    }
    .restrict {
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
      min-width: min(22rem, 100%);
      text-align: left;
    }
    textarea {
      font: inherit;
      padding: 0.4rem;
      border: 1px solid var(--text);
      border-radius: var(--radius);
      background: var(--bg);
      color: var(--text);
    }
    .buttons {
      display: flex;
      gap: 0.4rem;
    }
  `,
})
export class RestrictedControlComponent {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  readonly reportId = input.required<string>();
  readonly restricted = input(false);
  /**
   * Increment 142 (F4 phase 2): the report's version, sent as If-Match. The report page passes the
   * version it shows; the case pages do not hold it, so the control reads it just before saving.
   */
  readonly version = input<number | null>(null);
  readonly changed = output<string>();
  protected readonly open = signal(false);
  protected readonly busy = signal(false);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected reason = '';
  protected readonly canChange = () => this.session.can('intake.report.decide', 'use');
  protected readonly label = () => (this.restricted() ? 'Lift the restriction' : 'Mark restricted');

  protected async save(): Promise<void> {
    this.busy.set(true);
    this.problem.set(null);
    try {
      const restricted = !this.restricted();
      const version = this.version() ?? (await this.api.report(this.reportId())).version;
      await this.api.intakePost(
        `reports/${this.reportId()}/restricted`,
        { restricted, reason: this.reason.trim() },
        version,
      );
      this.open.set(false);
      this.reason = '';
      this.changed.emit(restricted ? 'The record is restricted.' : 'The restriction is lifted.');
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
