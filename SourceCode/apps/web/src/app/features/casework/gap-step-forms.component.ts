import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { FormResponse } from '@ccwis/engine-forms';
import { CaseFormPanelComponent } from './case-form-panel.component';
import { GapAgreementStepComponent } from './gap-agreement-step.component';
import { GapAnnualReviewStepComponent } from './gap-annual-review-step.component';
import { GapApplicationStepComponent } from './gap-application-step.component';
import { GapClosingStepComponent } from './gap-closing-step.component';
import { GapDisclosureInfoComponent } from './gap-disclosure-info.component';
import { GapStepDecisionComponent } from './gap-step-decision.component';
import { GapSubsidyRateStepComponent } from './gap-subsidy-rate-step.component';
import { GapSuspensionStepComponent } from './gap-suspension-step.component';
import type { GapStepComponent, GapStepContext, GapStepRegistry } from './guardianship-steps';

// Increment 269: the application step is its own component (gap-application-step.component.ts).

/**
 * Increment 268: the disclosure checklist step, with its provider ID, guardians and history
 * (increment 189). Increment 270 (GAP2-8, GAP2-9): the video's sixteen items; items 1-5 are the
 * records' answers (read-only, with where each comes from), the disclosure date is the first save's,
 * the planning meeting and successor guardian start from the application, and the note says every
 * item must be Yes before it goes to the supervisor.
 */
@Component({
  selector: 'ccwis-gap-disclosure-step',
  imports: [CaseFormPanelComponent, GapDisclosureInfoComponent, GapStepDecisionComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let c = context();
    @if (c.guardianship.disclosureInfo; as info) {
      <ccwis-gap-disclosure-info [info]="info" />
    }
    @if (c.guardianship.documents; as d) {
      @if (d.disclosure.derived?.length) {
        <section class="sub" aria-label="Items set from the records">
          <h4 class="h4">Items 1 to 5 are set from the records</h4>
          <dl class="ds-dl">
            @for (x of d.disclosure.derived; track x.key; let i = $index) {
              <dt>Item {{ i + 1 }}: {{ x.value === 'yes' ? 'Yes' : 'No' }}</dt>
              <dd>{{ x.detail }}</dd>
            }
          </dl>
        </section>
      }
      <ccwis-case-form-panel
        formKey="casework.gap-disclosure"
        heading="Guardianship disclosure checklist"
        [initial]="initial()"
        [defaults]="starting()"
        [status]="d.disclosure.status"
        [savePath]="'guardianships/' + c.guardianship.id + '/disclosure'"
        [submitPath]="'guardianships/' + c.guardianship.id + '/disclosure/submit'"
        [version]="c.guardianship.version"
        [editable]="c.editable"
        (changed)="c.reload($event)"
      />
      <p class="ds-muted">
        <strong
          ><em
            >Note: every item on the disclosure checklist must be Yes before the checklist is sent to the
            supervisor for approval.</em
          ></strong
        >
      </p>
      <ccwis-gap-step-decision
        key="gd-dec"
        what="Disclosure checklist"
        [pending]="c.guardianship.disclosureInfo?.pending"
        (decided)="c.reload($event)"
      />
    }
  `,
})
export class GapDisclosureStepComponent implements GapStepComponent {
  readonly context = input.required<GapStepContext>();
  /** Items 1-5 as the records answer them now. */
  private readonly derived = computed<FormResponse>(() =>
    Object.fromEntries(
      (this.context().guardianship.documents?.disclosure.derived ?? []).map((x) => [x.key, x.value]),
    ),
  );
  /** The saved answers; while it can be changed, with items 1-5 as the records answer them now. */
  protected readonly initial = computed<FormResponse | null>(() => {
    const d = this.context().guardianship.documents?.disclosure;
    if (!d?.answers) return null;
    const open = d.status !== 'submitted' && d.status !== 'approved';
    return open ? { ...d.answers, ...this.derived() } : d.answers;
  });
  /** A new checklist: today, the application's meeting date and successor, items 1-5. */
  protected readonly starting = computed<FormResponse>(() => {
    const pre = this.context().guardianship.documents?.disclosure.prefill;
    const given = Object.entries(pre ?? {}).filter(([, v]) => v !== null) as [string, string][];
    return { ...Object.fromEntries(given), ...this.derived() };
  });
}

/**
 * The steps this release draws. Increments 274-278 add `agreement`, `subsidy-rate`,
 * `annual-review` and `suspension`.
 */
export const GAP_STEP_COMPONENTS: GapStepRegistry = {
  application: GapApplicationStepComponent,
  // Increment 274 (GAP1-33…1-41, GAP2-6): the guardianship agreement.
  agreement: GapAgreementStepComponent,
  disclosure: GapDisclosureStepComponent,
  closing: GapClosingStepComponent,
  // Increment 275 (GAP3-10…3-21): the rate periods of the guardianship agreement.
  'subsidy-rate': GapSubsidyRateStepComponent,
  // Increment 277 (GAP3-22, GAP4-37…4-41): the annual reviews of the guardianship agreement.
  'annual-review': GapAnnualReviewStepComponent,
  // Increment 278 (GAP4-7…4-12, GAP4-33…4-36): the suspensions of the guardianship agreement.
  suspension: GapSuspensionStepComponent,
};
