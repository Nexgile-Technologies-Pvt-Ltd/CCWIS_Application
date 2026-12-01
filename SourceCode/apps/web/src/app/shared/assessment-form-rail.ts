import { Injectable, signal } from '@angular/core';
import type { FormRailModel, RailApproval, RailFollowUp } from '@ccwis/design/angular';
export { approvalTrail } from './assessment-trail';

/** What an open stepper form shows in the page's rail (increment 206). */
export interface OpenFormRail {
  /** The form's live rail model (`FormRendererComponent.rail`). */
  readonly model: () => FormRailModel;
  /** Moves to a missing answer (`FormRendererComponent.jumpTo`). */
  readonly jump: (field: string) => void;
  readonly trail: readonly RailApproval[];
  readonly followUps: readonly RailFollowUp[];
  /** Increment 205: a linked follow-up's "Start the assessment" was chosen (its key). */
  readonly follow?: (key: string) => void;
  /** Who opened it (only the owner clears it). */
  readonly owner: object;
}

/**
 * Increment 206 (host wiring for the instrument batches): the stepper form that is open on a record
 * page. The assessment form registers itself here; the page's record layout shows it in its rail
 * slot (`<ccwis-assessment-form-rail rail />`), above the record's own widgets.
 */
@Injectable({ providedIn: 'root' })
export class AssessmentFormRail {
  readonly open = signal<OpenFormRail | null>(null);

  show(rail: OpenFormRail): void {
    this.open.set(rail);
  }

  clear(owner: object): void {
    if (this.open()?.owner === owner) this.open.set(null);
  }
}
