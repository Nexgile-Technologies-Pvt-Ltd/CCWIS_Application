import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
  viewChildren,
} from '@angular/core';
import { FormsModule, NgForm } from '@angular/forms';
import { IconComponent, shortDate } from '@ccwis/design/angular';
import type { AdoptionStepperView } from '../../../core/api/adoption-types';
import { CcwisApi } from '../../../core/api/ccwis-api';
import { RichTextComponent } from '../../../shared/rich-text.component';
import { keepEdits, rowsOf, saveSection, type SubStepSaved } from './planning-save';

type Effort = {
  effortOn: string;
  type: string | null;
  notes: string | null;
};

/**
 * Increment 281 (ADP1-36, ADP3-7, ADP3-8): Adoption efforts. Either reasonable but unsuccessful
 * efforts to place the child without assistance (with the efforts to place without subsidy) or the
 * exception granted in the child's best interests with its date and time; notes as rich text; the
 * "Add effort" dialog (effort date required, past dates allowed). Save, or Save and continue.
 */
@Component({
  selector: 'ccwis-planning-efforts',
  imports: [FormsModule, IconComponent, RichTextComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './planning-substep.css',
  template: `
    <form (ngSubmit)="save(false)" (input)="touch()" (change)="touch()">
      <fieldset class="ds-form-group" [disabled]="!editable()">
        <legend><ds-icon name="trending_up" [size]="20" />Adoption planning</legend>
        <label class="ds-check"
          ><input type="checkbox" name="wa" [(ngModel)]="m.effortsWithoutAssistance" /> Reasonable but
          unsuccessful efforts have been made to place the child without assistance</label
        >
        <label class="ds-check"
          ><input type="checkbox" name="ex" [(ngModel)]="m.exceptionGranted" /> Exception granted in the
          child's best interests</label
        >
        @if (m.exceptionGranted) {
          <div class="ds-field">
            <label for="pe-exat"
              >Date and time the exception was granted in the child's best interests
              <span class="ds-req">(required)</span></label
            >
            <input id="pe-exat" type="datetime-local" name="exat" [(ngModel)]="m.exceptionGrantedAt" />
          </div>
        }
        <p class="ds-hint">
          Choose one: the reasonable efforts, or the exception in the child's best interests.
        </p>
        <ccwis-rich-text
          id="pe-notes"
          label="Notes"
          placeholder="Notes"
          [disabled]="!editable()"
          [value]="m.effortsNotes"
          (valueChange)="m.effortsNotes = $event; touch()"
        />
      </fieldset>

      <div class="grid-head">
        <h3 id="pe-grid-h">Efforts to place the child without subsidy</h3>
        @if (editable()) {
          <button type="button" class="ds-btn" (click)="openAdd()">
            <ds-icon name="add" [size]="18" /> Add effort
          </button>
        }
      </div>
      <div class="table-wrap">
        <table aria-labelledby="pe-grid-h">
          <thead>
            <tr>
              <th scope="col">Effort date</th>
              <th scope="col">Type of effort</th>
              <th scope="col">Notes</th>
              @if (editable()) {
                <th scope="col">Action</th>
              }
            </tr>
          </thead>
          <tbody>
            @for (e of efforts(); track $index) {
              <tr>
                <td>{{ date(e.effortOn) }}</td>
                <td>{{ e.type }}</td>
                <td>{{ e.notes }}</td>
                @if (editable()) {
                  <td class="row-actions">
                    <button type="button" class="ds-btn" (click)="openAdd($index)">
                      <ds-icon name="edit" [size]="16" /> Edit<span class="sr-only">
                        the effort of {{ date(e.effortOn) }}</span
                      >
                    </button>
                    <button type="button" class="ds-btn danger" (click)="remove($index)">
                      <ds-icon name="delete" [size]="16" /> Remove<span class="sr-only">
                        the effort of {{ date(e.effortOn) }}</span
                      >
                    </button>
                  </td>
                }
              </tr>
            } @empty {
              <tr>
                <td [attr.colspan]="editable() ? 4 : 3" class="ds-muted">No effort details added</td>
              </tr>
            }
          </tbody>
        </table>
      </div>

      @if (editable()) {
        <div class="actions">
          <button type="button" class="ds-btn primary" [disabled]="busy()" (click)="save(true)">
            <ds-icon name="arrow_forward" [size]="18" /> Save and continue
          </button>
          <button type="submit" class="ds-btn" [disabled]="busy()">Save</button>
        </div>
      }
    </form>

    <dialog #dialog aria-labelledby="pe-add-h">
      <form (ngSubmit)="addEffort()">
        <h2 id="pe-add-h">
          {{ editing() === null ? 'Add effort' : 'Edit effort' }}
          <button type="button" class="icon-btn" aria-label="Close" (click)="closeAdd()">
            <ds-icon name="close" [size]="20" />
          </button>
        </h2>
        <div class="ds-field">
          <label for="pe-on">Effort date <span class="ds-req">(required)</span></label>
          <input id="pe-on" type="date" name="on" required [(ngModel)]="draft.effortOn" />
        </div>
        <div class="ds-field">
          <label for="pe-type">Type of effort</label>
          <textarea id="pe-type" name="type" rows="2" [(ngModel)]="draft.type"></textarea>
        </div>
        <div class="ds-field">
          <label for="pe-dnotes">Notes</label>
          <textarea id="pe-dnotes" name="notes" rows="3" [(ngModel)]="draft.notes"></textarea>
        </div>
        <div class="actions">
          <button type="submit" class="ds-btn primary" [disabled]="!draft.effortOn || busy()">Save</button>
          <button type="button" class="ds-btn" (click)="closeAdd()">Cancel</button>
        </div>
      </form>
    </dialog>
  `,
})
export class PlanningEffortsComponent {
  private readonly api = inject(CcwisApi);
  readonly view = input.required<AdoptionStepperView>();
  readonly editable = input(false);
  readonly saved = output<SubStepSaved>();
  readonly failed = output<unknown>();
  readonly dirty = output<boolean>();
  /** Saved forms are pristine again, so the app's leave guard does not ask about them. */
  private readonly forms = viewChildren(NgForm);
  protected readonly busy = signal(false);
  protected readonly efforts = signal<Effort[]>([]);
  protected readonly editing = signal<number | null>(null);
  protected readonly date = shortDate;
  protected m = this.blank();
  protected draft: Effort = { effortOn: '', type: null, notes: null };
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    effect(() => {
      const a = this.view().planning?.answers ?? {};
      untracked(() => {
        // Increment 287 (found by the live walk): a view reloaded after an earlier save must not
        // wipe what the worker has typed since (planning-save.ts, keepEdits).
        if (keepEdits(this.forms())) return;
        this.m = {
          effortsWithoutAssistance: a['effortsWithoutAssistance'] === true,
          exceptionGranted: a['exceptionGranted'] === true,
          exceptionGrantedAt: String(a['exceptionGrantedAt'] ?? ''),
          effortsNotes: String(a['effortsNotes'] ?? ''),
        };
        this.efforts.set(rowsOf<Effort>(a['effortsWithoutSubsidy']));
        this.dirty.emit(false);
      });
    });
  }

  private blank() {
    return {
      effortsWithoutAssistance: false,
      exceptionGranted: false,
      exceptionGrantedAt: '',
      effortsNotes: '',
    };
  }

  protected touch(): void {
    if (this.editable()) this.dirty.emit(true);
  }

  protected openAdd(index: number | null = null): void {
    this.editing.set(index);
    const e = index === null ? null : this.efforts()[index];
    this.draft = e ? { ...e } : { effortOn: '', type: null, notes: null };
    this.dialog().nativeElement.showModal();
  }

  protected closeAdd(): void {
    this.dialog().nativeElement.close();
  }

  /** ADP3-8: the effort joins the grid and the sub-step is saved. */
  protected async addEffort(): Promise<void> {
    if (!this.draft.effortOn) return;
    const row = {
      effortOn: this.draft.effortOn,
      type: this.draft.type || null,
      notes: this.draft.notes || null,
    };
    const i = this.editing();
    this.efforts.update((list) => (i === null ? [...list, row] : list.map((x, k) => (k === i ? row : x))));
    this.closeAdd();
    await this.save(false, 'Effort saved.');
  }

  protected async remove(index: number): Promise<void> {
    this.efforts.update((list) => list.filter((_, k) => k !== index));
    await this.save(false, 'Effort removed.');
  }

  protected async save(next: boolean, message = 'Adoption efforts saved.'): Promise<void> {
    this.busy.set(true);
    try {
      await saveSection(this.api, this.view(), 'efforts', {
        effortsWithoutAssistance: this.m.effortsWithoutAssistance,
        exceptionGranted: this.m.exceptionGranted,
        exceptionGrantedAt: this.m.exceptionGranted ? this.m.exceptionGrantedAt || null : null,
        effortsNotes: this.m.effortsNotes || null,
        effortsWithoutSubsidy: this.efforts(),
      });
      for (const form of this.forms()) form.control.markAsPristine();
      this.dirty.emit(false);
      this.saved.emit({ message, next });
    } catch (err) {
      this.failed.emit(err);
    } finally {
      this.busy.set(false);
    }
  }
}
