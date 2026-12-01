import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { StaffRef } from '../../core/api/ccwis-api';

/**
 * Increment 236 (out-of-home spec part B, B12 versions grid; OOH-40 "the paper-plane button sends
 * it; assign a supervisor"): the routing grid NAME / ZIP CODE / TYPE OF WORKER / UNIT, as the Assign
 * Case dialog's worker grid shows them (the directory holds no zip code yet: "N/A", as there). One
 * supervisor is chosen with a radio button; the last choice is preselected.
 */
@Component({
  selector: 'ccwis-plan-routing-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dialog aria-labelledby="pr-h">
      <div class="head">
        <h2 id="pr-h">Send to supervisor</h2>
        <button type="button" class="ds-btn close" aria-label="Close" (click)="close()">×</button>
      </div>
      <p>{{ subject() }}</p>
      <div class="wrap" tabindex="0" role="region" aria-labelledby="pr-h">
        <table class="grid">
          <caption class="sr-only">
            Choose the supervisor who approves this service plan version
          </caption>
          <thead>
            <tr>
              <th scope="col"><span class="sr-only">Choose</span></th>
              <th scope="col">Name</th>
              <th scope="col">Zip code</th>
              <th scope="col">Type of worker</th>
              <th scope="col">Unit</th>
            </tr>
          </thead>
          <tbody>
            @for (s of supervisors(); track s.id) {
              <tr>
                <td>
                  <input
                    type="radio"
                    name="plan-supervisor"
                    [id]="'pr-' + s.id"
                    [value]="s.id"
                    [checked]="chosen() === s.id"
                    (change)="chosen.set(s.id)"
                  />
                </td>
                <th scope="row">
                  <label [for]="'pr-' + s.id">{{ s.displayName }}</label>
                </th>
                <td>N/A</td>
                <td>{{ (s.roles ?? []).join(', ') || '—' }}</td>
                <td>{{ s.unit || '—' }}</td>
              </tr>
            } @empty {
              <tr>
                <td colspan="5">No supervisor can approve service plans. Ask your administrator.</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      @if (missing()) {
        <p class="ds-error" role="alert">Choose a supervisor.</p>
      }
      <div class="actions">
        <button type="button" class="ds-btn" (click)="close()">Cancel</button>
        <button type="button" class="ds-btn primary" [disabled]="busy()" (click)="confirm()">Send</button>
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
      width: min(48rem, calc(100vw - 2rem));
    }
    dialog::backdrop {
      background: var(--backdrop, rgb(0 0 0 / 0.45));
    }
    .head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 1rem;
    }
    h2 {
      margin: 0;
      font-size: 1.25rem;
    }
    .wrap {
      overflow: auto;
      max-height: 60vh;
      margin: 0.75rem 0;
    }
    .grid {
      width: 100%;
      border-collapse: collapse;
    }
    .grid th,
    .grid td {
      text-align: left;
      padding: 0.4rem 0.5rem;
      border-bottom: 1px solid var(--border);
    }
    .grid th[scope='row'] {
      font-weight: normal;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
    }
  `,
})
export class PlanRoutingDialogComponent {
  readonly supervisors = input.required<readonly StaffRef[]>();
  readonly busy = input(false);
  /** What is being sent, e.g. "SPLAN- 10/01/2026 09:30:12 AM". */
  readonly subject = input('');
  /** Emits the chosen supervisor's id. */
  readonly chosenSupervisor = output<string>();
  protected readonly chosen = signal('');
  protected readonly missing = signal(false);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  open(preselected = ''): void {
    this.chosen.set(this.supervisors().some((s) => s.id === preselected) ? preselected : '');
    this.missing.set(false);
    this.dialog().nativeElement.showModal();
  }

  close(): void {
    this.dialog().nativeElement.close();
  }

  protected confirm(): void {
    if (!this.chosen()) {
      this.missing.set(true);
      return;
    }
    this.chosenSupervisor.emit(this.chosen());
    this.close();
  }
}
