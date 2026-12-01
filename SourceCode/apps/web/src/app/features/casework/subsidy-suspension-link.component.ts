import { ChangeDetectionStrategy, Component, effect, inject, input, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { AlertComponent } from '@ccwis/design/angular';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CcwisApi } from '../../core/api/ccwis-api';
import type { GuardianshipView } from '../../core/api/guardianship-types';
import { SubsidySuspensionApi } from '../../core/api/subsidy-suspension-api';
import { gapStepRoute } from './guardianship-steps';
import { adoptionCaseDestination } from './adoption/adoption-case-agreement';

/**
 * Increment 278 (GAP4-11, GAP4-34): the approval inbox's link to a suspension,
 * `/app/casework/cases/:id/subsidy-suspensions/:suspensionId`, and the placement overlap error's
 * link, `/app/casework/cases/:id/subsidy-suspensions?child=` (GAP4-4). It opens the Guardianship
 * planning "Suspension" step of the child's guardianship, or, for an adoption
 * suspension, the "Suspension of payments" tab of the adoption case that holds the agreement now
 * (increment 284; before the move, the case's Adoption tab).
 */
@Component({
  selector: 'ccwis-subsidy-suspension-link',
  imports: [AlertComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (problem(); as p) {
      <ds-alert type="error" heading="The suspension could not be opened" [reference]="p.reference">
        <p>{{ p.message }}</p>
      </ds-alert>
    } @else {
      <p class="ds-muted" aria-live="polite">Opening the suspensions…</p>
    }
  `,
})
export class SubsidySuspensionLinkComponent {
  private readonly api = inject(CcwisApi);
  private readonly suspensions = inject(SubsidySuspensionApi);
  private readonly router = inject(Router);
  readonly id = input.required<string>();
  /** The inbox's suspension (absent on the placement overlap link). */
  readonly suspensionId = input<string | undefined>(undefined);
  /** The child of the placement overlap link. */
  readonly child = input<string | undefined>(undefined);
  protected readonly problem = signal<ApiProblem | null>(null);

  constructor() {
    effect(() => {
      const [id, sid, child] = [this.id(), this.suspensionId(), this.child()];
      untracked(() => void this.open(id, sid, child));
    });
  }

  private async open(caseId: string, suspensionId?: string, child?: string): Promise<void> {
    try {
      const at = suspensionId
        ? await this.suspensions.locate(suspensionId)
        : { childPersonId: child ?? '', program: 'guardianship' as const, caseId };
      // Increment 284: an adoption suspension on an adoption case opens its Suspension of payments tab.
      if (at.program === 'adoption') {
        const to = await adoptionCaseDestination(this.api, at.caseId, 'suspensions');
        if (to) {
          await this.router.navigate(to.commands, { queryParams: to.queryParams, replaceUrl: true });
          return;
        }
      }
      if (at.program === 'guardianship' && at.childPersonId) {
        const list = await this.api.caseworkGet<GuardianshipView[]>(`cases/${caseId}/guardianships`);
        const mine = list.filter((g) => g.childPersonId === at.childPersonId);
        const g = mine.find((x) => x.status !== 'withdrawn') ?? mine[0];
        if (g) {
          await this.router.navigate(gapStepRoute(caseId, g.id, 'suspension'), { replaceUrl: true });
          return;
        }
      }
      await this.router.navigate(['/app/casework/cases', caseId], {
        queryParams: { tab: at.program === 'adoption' || !suspensionId ? 'adoption' : 'guardianship' },
        replaceUrl: true,
      });
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }
}
