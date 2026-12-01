import { ChangeDetectionStrategy, Component, effect, inject, input, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { AlertComponent } from '@ccwis/design/angular';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CcwisApi } from '../../core/api/ccwis-api';
import type { GapStepKey, GuardianshipView } from '../../core/api/guardianship-types';
import {
  type AgreementDocumentsSub,
  agreementDocumentsLink,
  agreementDocumentsSub,
  isAdoptionCase,
} from './adoption/adoption-case-agreement';
import { subsidyTabRoute } from './adoption/adoption-subsidy';
import { gapStepRoute } from './guardianship-steps';

const GAP_STEP: Readonly<Record<AgreementDocumentsSub, GapStepKey>> = {
  agreement: 'agreement',
  rates: 'subsidy-rate',
  reviews: 'annual-review',
  suspensions: 'suspension',
  changes: 'agreement',
  downloads: 'agreement',
};

/**
 * Increment 284 (ADP4-38, GAP2-2): `/app/casework/cases/:id/agreement-documents/:sub`, the link of the
 * adoption case rail and of the Workspace notices to a child's subsidy records. On an adoption case
 * it opens the Agreement documents tab at the sub-tab; with `?program=guardianship&child=` the
 * guardianship planning step of the child; an adoption agreement not moved yet opens the adoption
 * planning page's subsidy stop (rates, agreement) or the case's Adoption tab.
 */
@Component({
  selector: 'ccwis-subsidy-records-link',
  imports: [AlertComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (problem(); as p) {
      <ds-alert type="error" heading="The subsidy records could not be opened" [reference]="p.reference">
        <p>{{ p.message }}</p>
      </ds-alert>
    } @else {
      <p class="ds-muted" aria-live="polite">Opening the subsidy records…</p>
    }
  `,
})
export class SubsidyRecordsLinkComponent {
  private readonly api = inject(CcwisApi);
  private readonly router = inject(Router);
  readonly id = input.required<string>();
  readonly sub = input.required<string>();
  readonly program = input<string | undefined>(undefined);
  readonly child = input<string | undefined>(undefined);
  protected readonly problem = signal<ApiProblem | null>(null);

  constructor() {
    effect(() => {
      const args = [this.id(), agreementDocumentsSub(this.sub()), this.program(), this.child()] as const;
      untracked(() => void this.open(...args));
    });
  }

  private async open(caseId: string, sub: AgreementDocumentsSub, program?: string, child?: string) {
    try {
      const go = (commands: readonly string[], queryParams = {}) =>
        this.router.navigate([...commands], { queryParams, replaceUrl: true });
      if (program === 'guardianship' && child) {
        const list = await this.api.caseworkGet<GuardianshipView[]>(`cases/${caseId}/guardianships`);
        const mine = list.filter((g) => g.childPersonId === child);
        const g = mine.find((x) => x.status !== 'withdrawn') ?? mine[0];
        await (g ? go(gapStepRoute(caseId, g.id, GAP_STEP[sub])) : go(['/app/casework/cases', caseId]));
        return;
      }
      if (isAdoptionCase(await this.api.serviceCase(caseId))) {
        const to = agreementDocumentsLink(caseId, sub);
        await go(to.commands, to.queryParams);
        return;
      }
      const adoption = child
        ? (await this.api.adoptions(caseId)).find(
            (a) => a.childPersonId === child && a.status !== 'withdrawn',
          )
        : undefined;
      if (adoption && (sub === 'rates' || sub === 'agreement'))
        await go(subsidyTabRoute(caseId, adoption.id, sub === 'rates' ? 'rates' : 'agreement'));
      else await go(['/app/casework/cases', caseId], { tab: 'adoption' });
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }
}
