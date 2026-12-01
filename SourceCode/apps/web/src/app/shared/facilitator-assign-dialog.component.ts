import {
  ChangeDetectionStrategy,
  Component,
  computed,
  type ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { toProblem } from '../core/api/api';
import { CcwisApi } from '../core/api/ccwis-api';

export interface FacilitatorOptions {
  readonly responsibility: string;
  readonly units: readonly { id: string; name: string }[];
  readonly defaultUnitId: string | null;
  readonly workers: readonly {
    id: string;
    displayName: string;
    homeUnitId: string | null;
    caseLoad: number;
  }[];
}

/**
 * Increment 209 (owner decision Q3; 209.md "Assign to Facilitator"): after the supervisor accepts a
 * facilitated meeting referral, a modal offers the meeting facilitation unit ("Assign to another
 * UNIT" opens the list; otherwise the supervisor's own unit) and a social worker in it (the
 * facilitator). CANCEL closes it; SAVE records the case assignment on the server (audited).
 */
@Component({
  selector: 'ccwis-facilitator-assign-dialog',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dialog [attr.aria-labelledby]="id + '-h'" (cancel)="close()">
      <form (ngSubmit)="save()" novalidate>
        <h2 [id]="id + '-h'">Assign to Facilitator</h2>
        @if (problem()) {
          <div class="ds-error" role="alert">{{ problem() }}</div>
        }
        <label class="check">
          <input
            type="checkbox"
            name="other"
            [ngModel]="otherUnit()"
            (ngModelChange)="otherUnit.set($event)"
          />
          Assign to another UNIT
        </label>
        <div class="ds-field">
          <label [for]="id + '-u'">Select a Unit <span class="ds-req">(required)</span></label>
          <select
            [id]="id + '-u'"
            name="unit"
            [disabled]="!otherUnit() && !!options()?.defaultUnitId"
            [ngModel]="unitId()"
            (ngModelChange)="unitId.set($event); userId.set('')"
          >
            <option value="">Select</option>
            @for (u of options()?.units ?? []; track u.id) {
              <option [value]="u.id">{{ u.name }}</option>
            }
          </select>
        </div>
        <div class="ds-field">
          <label [for]="id + '-w'">Select a social worker <span class="ds-req">(required)</span></label>
          <select [id]="id + '-w'" name="worker" [ngModel]="userId()" (ngModelChange)="userId.set($event)">
            <option value="">Select</option>
            @for (w of workers(); track w.id) {
              <option [value]="w.id">{{ w.displayName }} ({{ w.caseLoad }} open cases)</option>
            }
          </select>
        </div>
        <div class="actions">
          <button type="button" class="ds-btn" (click)="close()">Cancel</button>
          <button type="submit" class="ds-btn primary" [disabled]="busy()">Save</button>
        </div>
      </form>
    </dialog>
  `,
  styles: `
    dialog {
      max-width: 32rem;
      width: calc(100% - 2rem);
    }
    .check {
      display: flex;
      gap: 0.5rem;
      align-items: center;
      margin-bottom: 0.75rem;
    }
    .actions {
      display: flex;
      gap: 0.5rem;
      justify-content: flex-end;
    }
  `,
})
export class FacilitatorAssignDialogComponent {
  private readonly api = inject(CcwisApi);
  readonly assessmentId = input.required<string>();
  /** Closed: saved (the facilitator's name) or cancelled (null). */
  readonly closed = output<string | null>();

  protected readonly id = `fa${Math.random().toString(36).slice(2, 8)}`;
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  protected readonly options = signal<FacilitatorOptions | null>(null);
  protected readonly otherUnit = signal(false);
  protected readonly unitId = signal('');
  protected readonly userId = signal('');
  protected readonly problem = signal('');
  protected readonly busy = signal(false);
  protected readonly workers = computed(() =>
    (this.options()?.workers ?? []).filter((w) => w.homeUnitId === this.unitId()),
  );

  /** Loads the units and workers, then shows the modal. */
  async open(): Promise<void> {
    this.problem.set('');
    try {
      const o = await this.api.caseworkGet<FacilitatorOptions>(
        `assessments/${this.assessmentId()}/facilitator-options`,
      );
      this.options.set(o);
      this.otherUnit.set(!o.defaultUnitId);
      this.unitId.set(o.defaultUnitId ?? '');
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
    this.dialog().nativeElement.showModal();
  }

  protected close(): void {
    this.dialog().nativeElement.close();
    this.closed.emit(null);
  }

  protected async save(): Promise<void> {
    if (!this.unitId() || !this.userId()) {
      this.problem.set('Please select a unit and a social worker.');
      return;
    }
    this.busy.set(true);
    try {
      const out = await this.api.casework<{ facilitator: string }>(
        `assessments/${this.assessmentId()}/facilitator`,
        { unitId: this.unitId(), userId: this.userId() },
      );
      this.dialog().nativeElement.close();
      this.closed.emit(out.facilitator);
    } catch (err) {
      const p = toProblem(err);
      this.problem.set([p.message, ...p.details.map((d) => d.message)].join(' '));
    } finally {
      this.busy.set(false);
    }
  }
}
