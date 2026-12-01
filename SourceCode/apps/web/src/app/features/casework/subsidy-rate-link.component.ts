import { ChangeDetectionStrategy, Component, effect, inject, input, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { AlertComponent } from '@ccwis/design/angular';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CcwisApi } from '../../core/api/ccwis-api';
import type { GuardianshipView } from '../../core/api/guardianship-types';
import { SubsidyRateApi } from '../../core/api/subsidy-rate-api';
import { subsidyTabRoute } from './adoption/adoption-subsidy';
import { gapStepRoute } from './guardianship-steps';
import { adoptionCaseDestination } from './adoption/adoption-case-agreement';

/**
 * Increment 275 (GAP3-14, ADP3-39): the approval inbox's link to a rate period,
 * `/app/casework/cases/:id/subsidy-rates/:rateId`. It opens the Guardianship planning "Subsidy
 * rate" step of the child's guardianship; increment 282: an adoption rate opens the adoption
 * planning page's Adoption subsidy stop at its Subsidy rates tab (else the case's Adoption tab).
 */
@Component({
  selector: 'ccwis-subsidy-rate-link',
  imports: [AlertComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (problem(); as p) {
      <ds-alert type="error" heading="The rate could not be opened" [reference]="p.reference">
        <p>{{ p.message }}</p>
      </ds-alert>
    } @else {
      <p class="ds-muted" aria-live="polite">Opening the subsidy rate…</p>
    }
  `,
})
export class SubsidyRateLinkComponent {
  private readonly api = inject(CcwisApi);
  private readonly rates = inject(SubsidyRateApi);
  private readonly router = inject(Router);
  readonly id = input.required<string>();
  readonly rateId = input.required<string>();
  protected readonly problem = signal<ApiProblem | null>(null);

  constructor() {
    effect(() => {
      const [id, rateId] = [this.id(), this.rateId()];
      untracked(() => void this.open(id, rateId));
    });
  }

  private async open(caseId: string, rateId: string): Promise<void> {
    try {
      const at = await this.rates.locate(rateId);
      if (at.program === 'guardianship') {
        const list = await this.api.caseworkGet<GuardianshipView[]>(`cases/${caseId}/guardianships`);
        const mine = list.filter((g) => g.childPersonId === at.childPersonId);
        const g = mine.find((x) => x.status !== 'withdrawn') ?? mine[0];
        if (g) {
          await this.router.navigate(gapStepRoute(caseId, g.id, 'subsidy-rate'), { replaceUrl: true });
          return;
        }
      }
      // Increment 284: an adoption record on an adoption case opens its Agreement documents tab.
      if (at.program === 'adoption') {
        const to = await adoptionCaseDestination(this.api, at.caseId, 'rates');
        if (to) {
          await this.router.navigate(to.commands, { queryParams: to.queryParams, replaceUrl: true });
          return;
        }
      }
      if (at.program === 'adoption') {
        const list = (await this.api.adoptions(caseId)).filter((a) => a.childPersonId === at.childPersonId);
        const a = list.find((x) => x.status !== 'withdrawn') ?? list[0];
        if (a) {
          await this.router.navigate(subsidyTabRoute(caseId, a.id, 'rates'), { replaceUrl: true });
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
