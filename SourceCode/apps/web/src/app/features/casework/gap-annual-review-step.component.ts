import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { SubsidyAnnualReviewsComponent } from '../finance/subsidy-annual-reviews.component';
import type { GapStepComponent, GapStepContext } from './guardianship-steps';

/**
 * Increment 277 (GAP3-22, GAP4-37…4-41): the Guardianship planning "Annual review" step: the
 * reusable annual reviews of the child's guardianship agreement. It waits for an approved subsidy
 * rate (`casework.gap-step-order`, checked by the server as well). As the rate step, it is worked
 * once the guardianship is granted (finalised); a withdrawn guardianship is read only.
 */
@Component({
  selector: 'ccwis-gap-annual-review-step',
  imports: [SubsidyAnnualReviewsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let c = context();
    <ccwis-subsidy-annual-reviews
      [caseId]="c.caseView.id"
      [childPersonId]="c.guardianship.childPersonId"
      program="guardianship"
      [editable]="editable()"
      [announce]="false"
      (changed)="c.reload($event)"
    />
  `,
})
export class GapAnnualReviewStepComponent implements GapStepComponent {
  readonly context = input.required<GapStepContext>();
  protected readonly editable = computed(() => {
    const c = this.context();
    return !c.step.locked && c.guardianship.status !== 'withdrawn' && c.caseView.status === 'open';
  });
}
