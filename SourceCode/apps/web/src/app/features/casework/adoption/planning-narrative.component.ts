import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChildren,
} from '@angular/core';
import { FormsModule, NgForm } from '@angular/forms';
import { IconComponent } from '@ccwis/design/angular';
import type { AdoptionStepperView } from '../../../core/api/adoption-types';
import { CcwisApi } from '../../../core/api/ccwis-api';
import { agencyToday } from '../../../core/session/session.service';
import { RichTextComponent } from '../../../shared/rich-text.component';
import { keepEdits, saveSection, type SubStepSaved } from './planning-save';

/**
 * Increment 281 (ADP2-5): Narrative. The adoption plan begin date (today by default) and the
 * bio-psycho-socio-cultural history for child presentation and disclosure, as rich text: all the
 * agency knows about the child that must be given to the adoptive parents. Save is enabled once
 * something changed.
 */
@Component({
  selector: 'ccwis-planning-narrative',
  imports: [FormsModule, IconComponent, RichTextComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './planning-substep.css',
  template: `
    <form (ngSubmit)="save(false)" (input)="touch()" (change)="touch()">
      <fieldset class="ds-form-group" [disabled]="!editable()">
        <legend><ds-icon name="format_quote" [size]="20" />Narrative</legend>
        <div class="ds-field">
          <label for="pn-begin">Adoption plan begin date <span class="ds-req">(required)</span></label>
          <input id="pn-begin" type="date" name="begin" [(ngModel)]="m.planBeginOn" />
        </div>
        <ccwis-rich-text
          id="pn-history"
          label="Bio-psycho-socio-cultural history for child presentation and disclosure"
          [required]="true"
          hint="Medical, emotional, educational and family history; you may refer to the documents uploaded."
          placeholder="Notes"
          [disabled]="!editable()"
          [value]="m.history"
          (valueChange)="m.history = $event; touch()"
        />
      </fieldset>
      @if (editable()) {
        <div class="actions">
          <button type="button" class="ds-btn primary" [disabled]="busy()" (click)="save(true)">
            <ds-icon name="arrow_forward" [size]="18" /> Save and continue
          </button>
          <button type="submit" class="ds-btn" [disabled]="busy() || !changed()">Save</button>
        </div>
      }
    </form>
  `,
})
export class PlanningNarrativeComponent {
  private readonly api = inject(CcwisApi);
  readonly view = input.required<AdoptionStepperView>();
  readonly editable = input(false);
  readonly saved = output<SubStepSaved>();
  readonly failed = output<unknown>();
  readonly dirty = output<boolean>();
  /** Saved forms are pristine again, so the app's leave guard does not ask about them. */
  private readonly forms = viewChildren(NgForm);
  protected readonly busy = signal(false);
  protected readonly changed = signal(false);
  protected m = { planBeginOn: '', history: '' };

  constructor() {
    effect(() => {
      const a = this.view().planning?.answers ?? {};
      untracked(() => {
        // Increment 287 (found by the live walk): a view reloaded after an earlier save must not
        // wipe what the worker has typed since (planning-save.ts, keepEdits).
        if (keepEdits(this.forms())) return;
        this.m = {
          planBeginOn: String(a['planBeginOn'] ?? '') || agencyToday(),
          history: String(a['history'] ?? ''),
        };
        // A begin date filled with today is not saved yet.
        this.changed.set(!a['planBeginOn']);
        this.dirty.emit(false);
      });
    });
  }

  protected touch(): void {
    if (!this.editable()) return;
    this.changed.set(true);
    this.dirty.emit(true);
  }

  protected async save(next: boolean): Promise<void> {
    this.busy.set(true);
    try {
      await saveSection(this.api, this.view(), 'narrative', {
        planBeginOn: this.m.planBeginOn || null,
        history: this.m.history || null,
      });
      for (const form of this.forms()) form.control.markAsPristine();
      this.changed.set(false);
      this.dirty.emit(false);
      this.saved.emit({ message: 'Narrative saved.', next });
    } catch (err) {
      this.failed.emit(err);
    } finally {
      this.busy.set(false);
    }
  }
}
