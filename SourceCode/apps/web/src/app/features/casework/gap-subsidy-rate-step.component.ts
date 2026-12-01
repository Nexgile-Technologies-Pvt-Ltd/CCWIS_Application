import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { SubsidyRatePeriodsComponent } from '../finance/subsidy-rate-periods.component';
import type { GapStepComponent, GapStepContext } from './guardianship-steps';

/**
 * Increment 275 (GAP3-10…3-21): the Guardianship planning "Subsidy rate" step: the reusable rate
 * periods of the child's guardianship agreement. It waits for the saved closing checklist
 * (`casework.gap-step-order`, checked by the server as well). The case's family worker may work it
 * once the guardianship is granted too (finalised), so the step does not use the planning-only
 * `editable` of the page; a withdrawn guardianship is read only.
 */
@Component({
  selector: 'ccwis-gap-subsidy-rate-step',
  imports: [SubsidyRatePeriodsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let c = context();
    <ccwis-subsidy-rate-periods
      [caseId]="c.caseView.id"
      [childPersonId]="c.guardianship.childPersonId"
      program="guardianship"
      [editable]="editable()"
      [announce]="false"
      (changed)="c.reload($event)"
    />
  `,
})
export class GapSubsidyRateStepComponent implements GapStepComponent {
  readonly context = input.required<GapStepContext>();
  protected readonly editable = computed(() => {
    const c = this.context();
    return !c.step.locked && c.guardianship.status !== 'withdrawn' && c.caseView.status === 'open';
  });
}
