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
import { AlertComponent } from '@ccwis/design/angular';
import { CcwisApi, type ProgramAssignment } from '../core/api/ccwis-api';
import type { ParentProgramPrompt } from '../core/api/person-types';
import { agencyToday } from '../core/session/session.service';
import { type ApiProblem, toProblem } from '../core/api/api';

/** Increment 234 (spec part B §B5): the open-assignment alert, word for word. */
export const OPEN_ASSIGNMENT_ALERT =
  'There is an already existing Program Assignment that has not ended. Would you like to continue to add Program Assignment?';

type AddStep = 'person' | 'alert' | 'form';
export interface AreaOption {
  readonly key: string;
  readonly label: string;
}
export interface SubAreaOption extends AreaOption {
  readonly disabled: boolean;
}

/**
 * Increment 234 (OOH-25; spec part B §B5): the ADD ASSIGNMENT pop-up, a native modal dialog (focus
 * stays inside; Esc closes it). The person; then, when they already have an open assignment, the
 * "Program Assignment Alert" with CONTINUE / CANCEL; then Program Area*, Program Sub Area and Start
 * Date with PREVIOUS / SAVE. CONTINUE is sent as `confirmOpen`, which the API audits. Opened from a
 * parent prompt it starts with the person, the auxiliary program and the removal date filled in.
 */
@Component({
  selector: 'ccwis-program-assignment-add-dialog',
  imports: [FormsModule, AlertComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dialog aria-labelledby="pa-add-h" (close)="step.set('person')">
      @if (step() === 'alert') {
        <h2 id="pa-add-h">Program Assignment Alert</h2>
        <p>{{ alertText }}</p>
        <div class="actions">
          <button type="button" class="ds-btn primary" (click)="continueAdd()">Continue</button>
          <button type="button" class="ds-btn" (click)="close()">Cancel</button>
        </div>
      } @else {
        <h2 id="pa-add-h">Add assignment</h2>
        @if (problem(); as p) {
          <ds-alert type="error" heading="That did not work" [reference]="p.reference">
            <p>{{ p.message }}</p>
          </ds-alert>
        }
        @if (step() === 'person') {
          <div class="ds-field">
            <label for="pa-person">Person <span class="ds-req">(required)</span></label>
            <select id="pa-person" name="person" [(ngModel)]="adding.personId">
              <option value="">Choose…</option>
              @for (p of people(); track p.personId) {
                <option [value]="p.personId">{{ p.name }}</option>
              }
            </select>
          </div>
          <div class="actions">
            <button type="button" class="ds-btn primary" [disabled]="!adding.personId" (click)="next()">
              Next
            </button>
            <button type="button" class="ds-btn" (click)="close()">Cancel</button>
          </div>
        } @else {
          <form (ngSubmit)="save()" novalidate>
            <p class="ds-muted">{{ personName(adding.personId) }}</p>
            <div class="ds-field">
              <label for="pa-add-area">Program Area <span class="ds-req">(required)</span></label>
              <select
                id="pa-add-area"
                name="addArea"
                [(ngModel)]="adding.programArea"
                (ngModelChange)="adding.subProgramArea = ''"
                required
              >
                <option value="">Choose…</option>
                @for (o of areas(); track o.key) {
                  <option [value]="o.key">{{ o.label }}</option>
                }
              </select>
            </div>
            <div class="ds-field">
              <label for="pa-add-sub"
                >Program Sub Area
                @if (subAreas()(adding.programArea).length) {
                  <span class="ds-req">(required)</span>
                }
              </label>
              <select id="pa-add-sub" name="addSub" [(ngModel)]="adding.subProgramArea">
                <option value="">Choose…</option>
                @for (o of subAreas()(adding.programArea); track o.key) {
                  <option [value]="o.key" [disabled]="o.disabled">{{ o.label }}</option>
                }
              </select>
            </div>
            <div class="ds-field">
              <label for="pa-add-start">Start Date <span class="ds-req">(required)</span></label>
              <input
                id="pa-add-start"
                name="addStart"
                type="date"
                [(ngModel)]="adding.startOn"
                [attr.aria-invalid]="startMissing() ? 'true' : null"
                [attr.aria-describedby]="startMissing() ? 'pa-add-start-err' : null"
              />
              @if (startMissing()) {
                <p id="pa-add-start-err" class="ds-error">Please select Start Date.</p>
              }
            </div>
            <div class="ds-field">
              <label for="pa-add-end">End Date</label>
              <input id="pa-add-end" name="addEnd" type="date" [(ngModel)]="adding.endOn" />
            </div>
            <label class="ds-check"
              ><input type="checkbox" name="ifps" [(ngModel)]="adding.ifpsAtRisk" /> IFPS at-risk child</label
            >
            <div class="actions">
              <button type="button" class="ds-btn" (click)="previous()">Previous</button>
              <button type="submit" class="ds-btn primary" [disabled]="busy() || !adding.programArea">
                Save
              </button>
            </div>
          </form>
        }
      }
    </dialog>
  `,
  styles: `
    dialog {
      border: 1px solid var(--border);
      border-radius: var(--radius, 8px);
      background: var(--bg);
      color: var(--text);
      padding: 1.25rem;
      width: min(34rem, calc(100vw - 2rem));
    }
    dialog::backdrop {
      background: var(--backdrop, rgb(0 0 0 / 0.45));
    }
    h2 {
      margin-top: 0;
      font-size: 1.25rem;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      margin-top: 0.75rem;
    }
  `,
})
export class ProgramAssignmentAddDialogComponent {
  private readonly api = inject(CcwisApi);
  readonly recordType = input.required<'investigation.case' | 'casework.service-case'>();
  readonly recordId = input.required<string>();
  readonly people = input<readonly { personId: string; name: string }[]>([]);
  /** The open assignments on the record: a person with one gets the alert first. */
  readonly current = input<readonly ProgramAssignment[]>([]);
  /** The areas a worker may choose (system-only ones already left out). */
  readonly areas = input<readonly AreaOption[]>([]);
  readonly subAreas = input<(programArea: string) => SubAreaOption[]>(() => []);
  /** Emits the person's name after a save. */
  readonly saved = output<string>();

  protected readonly step = signal<AddStep>('person');
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly startMissing = signal(false);
  protected readonly alertText = OPEN_ASSIGNMENT_ALERT;
  protected adding = this.blank();
  /** The worker chose CONTINUE on the alert (sent as `confirmOpen`). */
  private confirmed = false;
  /** Opened from a parent prompt: PREVIOUS without the alert closes instead of choosing a person. */
  private fromPrompt = false;
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  open(prompt?: ParentProgramPrompt): void {
    this.problem.set(null);
    this.startMissing.set(false);
    this.confirmed = false;
    this.fromPrompt = !!prompt;
    this.adding = prompt
      ? {
          ...this.blank(),
          personId: prompt.personId,
          programArea: prompt.programArea,
          subProgramArea: prompt.subProgramArea ?? '',
          startOn: prompt.startOn,
        }
      : this.blank();
    this.step.set(prompt ? this.stepAfterPerson(prompt.personId) : 'person');
    this.dialog().nativeElement.showModal();
  }

  protected personName(personId: string): string {
    return this.people().find((p) => p.personId === personId)?.name ?? '';
  }

  protected next(): void {
    this.step.set(this.stepAfterPerson(this.adding.personId));
  }

  protected continueAdd(): void {
    this.confirmed = true;
    this.step.set('form');
  }

  protected previous(): void {
    this.problem.set(null);
    if (this.confirmed) {
      this.confirmed = false;
      this.step.set('alert');
    } else if (this.fromPrompt) this.close();
    else this.step.set('person');
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }

  protected async save(): Promise<void> {
    this.startMissing.set(!this.adding.startOn);
    if (!this.adding.startOn) return;
    this.problem.set(null);
    this.busy.set(true);
    try {
      await this.api.addProgramAssignment({
        personId: this.adding.personId,
        recordType: this.recordType(),
        recordId: this.recordId(),
        programArea: this.adding.programArea,
        ...(this.adding.subProgramArea ? { subProgramArea: this.adding.subProgramArea } : {}),
        startOn: this.adding.startOn,
        ...(this.adding.endOn ? { endOn: this.adding.endOn } : {}),
        ifpsAtRisk: this.adding.ifpsAtRisk,
        ...(this.confirmed ? { confirmOpen: true } : {}),
      });
      this.close();
      this.saved.emit(this.personName(this.adding.personId));
    } catch (err) {
      const p = toProblem(err);
      // Someone else opened an assignment meanwhile: the alert comes first.
      if (p.details.some((d) => d.code === 'OPEN_ASSIGNMENT')) this.step.set('alert');
      else this.problem.set(p);
    } finally {
      this.busy.set(false);
    }
  }

  private stepAfterPerson(personId: string): AddStep {
    return this.current().some((r) => r.personId === personId) ? 'alert' : 'form';
  }

  private blank() {
    return {
      personId: '',
      programArea: '',
      subProgramArea: '',
      startOn: agencyToday(),
      endOn: '',
      ifpsAtRisk: false,
    };
  }
}
