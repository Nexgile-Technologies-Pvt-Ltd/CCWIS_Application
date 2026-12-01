import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { SubsidySuspensionsComponent } from '../finance/subsidy-suspensions.component';
import type { GapStepComponent, GapStepContext } from './guardianship-steps';

/**
 * Increment 278 (GAP4-7…4-12, GAP4-25, GAP4-33…4-36): the Guardianship planning "Suspension" step:
 * the reusable suspensions of the child's guardianship agreement. It waits for the approved subsidy
 * rate (`casework.gap-step-order`, checked by the server as well). The guardianship is granted
 * (finalised) by then, so the step does not use the planning-only `editable` of the page; a withdrawn
 * guardianship is read only.
 */
@Component({
  selector: 'ccwis-gap-suspension-step',
  imports: [SubsidySuspensionsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let c = context();
    <ccwis-subsidy-suspensions
      [caseId]="c.caseView.id"
      [childPersonId]="c.guardianship.childPersonId"
      program="guardianship"
      [editable]="editable()"
      [announce]="false"
      (changed)="c.reload($event)"
    />
  `,
})
export class GapSuspensionStepComponent implements GapStepComponent {
  readonly context = input.required<GapStepContext>();
  protected readonly editable = computed(() => {
    const c = this.context();
    return !c.step.locked && c.guardianship.status !== 'withdrawn' && c.caseView.status === 'open';
  });
}
