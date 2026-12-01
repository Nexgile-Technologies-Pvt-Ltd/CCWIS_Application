import { ChangeDetectionStrategy, Component, effect, inject, input, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { AlertComponent } from '@ccwis/design/angular';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CcwisApi } from '../../core/api/ccwis-api';
import type { GuardianshipView } from '../../core/api/guardianship-types';
import { SubsidyReviewApi } from '../../core/api/subsidy-review-api';
import { gapStepRoute } from './guardianship-steps';
import { adoptionCaseDestination } from './adoption/adoption-case-agreement';

/**
 * Increment 277 (GAP4-39, ADP4-38): the approval inbox's link to an annual review,
 * `/app/casework/cases/:id/annual-reviews/:reviewId`. It opens the Guardianship planning "Annual
 * review" step of the child's guardianship, or, for an adoption review, the Annual reviews tab of the
 * adoption case that holds the agreement now (increment 284; before the move, the case's Adoption tab).
 */
@Component({
  selector: 'ccwis-subsidy-review-link',
  imports: [AlertComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (problem(); as p) {
      <ds-alert type="error" heading="The annual review could not be opened" [reference]="p.reference">
        <p>{{ p.message }}</p>
      </ds-alert>
    } @else {
      <p class="ds-muted" aria-live="polite">Opening the annual review…</p>
    }
  `,
})
export class SubsidyReviewLinkComponent {
  private readonly api = inject(CcwisApi);
  private readonly reviews = inject(SubsidyReviewApi);
  private readonly router = inject(Router);
  readonly id = input.required<string>();
  readonly reviewId = input.required<string>();
  protected readonly problem = signal<ApiProblem | null>(null);

  constructor() {
    effect(() => {
      const [id, reviewId] = [this.id(), this.reviewId()];
      untracked(() => void this.open(id, reviewId));
    });
  }

  private async open(caseId: string, reviewId: string): Promise<void> {
    try {
      const at = await this.reviews.locate(reviewId);
      // Increment 284: an adoption record on an adoption case opens its Agreement documents tab.
      if (at.program === 'adoption') {
        const to = await adoptionCaseDestination(this.api, at.caseId, 'reviews');
        if (to) {
          await this.router.navigate(to.commands, { queryParams: to.queryParams, replaceUrl: true });
          return;
        }
      }
      if (at.program === 'guardianship') {
        const list = await this.api.caseworkGet<GuardianshipView[]>(`cases/${caseId}/guardianships`);
        const mine = list.filter((g) => g.childPersonId === at.childPersonId);
        const g = mine.find((x) => x.status !== 'withdrawn') ?? mine[0];
        if (g) {
          await this.router.navigate(gapStepRoute(caseId, g.id, 'annual-review'), { replaceUrl: true });
          return;
        }
      }
      await this.router.navigate(['/app/casework/cases', caseId], {
        queryParams: { tab: at.program === 'adoption' ? 'adoption' : 'guardianship' },
        replaceUrl: true,
      });
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }
}
