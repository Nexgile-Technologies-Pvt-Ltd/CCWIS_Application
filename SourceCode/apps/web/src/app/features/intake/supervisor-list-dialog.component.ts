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
import type { StaffRef } from '../../core/api/ccwis-api';
import { UiSettings } from '../../core/ui-settings.service';

/**
 * Increment 145 (CJAMS "Supervisor List" on submit, v1 f0055 and v3 f0047): a modal grid of the
 * supervisors who decide intakes (name, agency, type of worker, unit), one chosen with a radio button;
 * SUBMIT FOR APPROVAL sends the intake to them. A choice is required (no "any supervisor"); the last
 * choice is preselected (increment 84).
 */
@Component({
  selector: 'ccwis-supervisor-list-dialog',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dialog aria-labelledby="sl-h">
      <div class="head">
        <h2 id="sl-h">Supervisor List</h2>
        <button type="button" class="ds-btn close" aria-label="Close" (click)="close()">×</button>
      </div>
      <div class="wrap" tabindex="0" role="region" aria-labelledby="sl-h">
        <table class="grid">
          <caption class="sr-only">
            Choose the supervisor who approves this intake
          </caption>
          <thead>
            <tr>
              <th scope="col"><span class="sr-only">Choose</span></th>
              <th scope="col">Name</th>
              <th scope="col">Agency</th>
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
                    name="supervisor"
                    [id]="'sl-' + s.id"
                    [value]="s.id"
                    [checked]="chosen() === s.id"
                    (change)="chosen.set(s.id)"
                  />
                </td>
                <th scope="row">
                  <label [for]="'sl-' + s.id">{{ s.displayName }}</label>
                </th>
                <td>{{ ui.agencyShortName() || '—' }}</td>
                <td>{{ (s.roles ?? []).join(', ') || '—' }}</td>
                <td>{{ s.unit || '—' }}</td>
              </tr>
            } @empty {
              <tr>
                <td colspan="5">No supervisor can approve intakes. Ask your administrator.</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      @if (missing()) {
        <p class="ds-error" role="alert">Choose a supervisor.</p>
      }
      <div class="actions">
        <button type="button" class="ds-btn primary" [disabled]="busy()" (click)="confirm()">
          Submit for approval
        </button>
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
    }
  `,
})
export class SupervisorListDialogComponent {
  protected readonly ui = inject(UiSettings);
  readonly supervisors = input.required<readonly StaffRef[]>();
  readonly busy = input(false);
  /** Emits the chosen supervisor's id. */
  readonly chosenSupervisor = output<string>();
  protected readonly chosen = signal('');
  protected readonly missing = signal(false);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    void this.ui.load();
  }

  /** Opens the list with `preselected` (the last supervisor chosen) ticked when it is listed. */
  open(preselected: string): void {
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
