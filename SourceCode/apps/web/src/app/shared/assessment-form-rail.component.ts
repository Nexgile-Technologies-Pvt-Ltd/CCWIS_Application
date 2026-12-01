import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormRailComponent } from '@ccwis/design/angular';
import { AssessmentFormRail } from './assessment-form-rail';

/**
 * Increment 206: the open stepper form's rail (score, decision, missing answers, approval trail and
 * follow-ups) in the record page's rail slot, above the record's own widgets. Empty when no stepper
 * form is open. Usage in a page: `<ccwis-assessment-form-rail rail />` inside `<ds-record-layout>`.
 */
@Component({
  selector: 'ccwis-assessment-form-rail',
  imports: [FormRailComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (rail.open(); as r) {
      <section class="form-rail" aria-labelledby="afr-h">
        <h2 id="afr-h" class="h3">Assessment at a glance</h2>
        <ds-form-rail
          [model]="r.model()"
          [trail]="r.trail"
          [followUps]="r.followUps"
          [level]="3"
          (jump)="r.jump($event)"
          (follow)="r.follow?.($event)"
        />
      </section>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .form-rail {
      margin-bottom: var(--density-gap);
    }
    h2 {
      margin: 0 0 var(--space-2);
    }
  `,
})
export class AssessmentFormRailComponent {
  protected readonly rail = inject(AssessmentFormRail);
}
