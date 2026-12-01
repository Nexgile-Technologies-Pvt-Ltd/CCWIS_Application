import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { IconComponent, shortDate } from '@ccwis/design/angular';
import type { IveInherited } from '../../core/api/eligibility-types';
import { CodeLabels } from '../../shared/labels';

/**
 * The facts a IV-E determination inherits, in the CJAMS worksheet steps (increment 170; FD 11
 * img26, img33, img23, img37): Step 1 Legal (removal and judicial determination), Step 2 AFDC
 * relatedness (age and citizenship), Step 3 Placement (placements and living arrangements of the
 * period). Read-only: they change on the case, court or person record.
 */
@Component({
  selector: 'ccwis-ive-steps',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './ive-page.component.css',
  template: `
    @let i = inherited();
    <section class="ds-card ds-banded block" aria-labelledby="st1-h">
      <header><h2 id="st1-h">Step 1 · Legal (from the case and court)</h2></header>
      <div class="ds-card-body">
        <h3 class="h3">Removal</h3>
        <div class="ds-detail-groups">
          <section class="ds-detail-group">
            <h4><ds-icon name="home" [size]="20" />Removal</h4>
            <dl class="ds-dl">
              <dt>Child physical removal date</dt>
              <dd>{{ date(i.legal.removedOn) }}</dd>
              <dt>Type of removal</dt>
              <dd>{{ codes.label('removal-manner', i.legal.manner) }}</dd>
              <dt>Is the child a safe haven baby?</dt>
              <dd>{{ i.legal.safeHaven ? 'Yes' : 'No' }}</dd>
              <dt>From whom the child was physically removed</dt>
              <dd>
                @for (p of i.legal.removedFrom; track p.personId) {
                  {{ p.name }} ({{ p.personNumber }}){{
                    p.relationship ? ' – ' + codes.label('relationship-type', p.relationship) : ''
                  }}
                  <br />
                } @empty {
                  No caregiver recorded on the case
                }
              </dd>
            </dl>
          </section>
          <section class="ds-detail-group">
            <h4><ds-icon name="location_on" [size]="20" />After removal</h4>
            <dl class="ds-dl">
              <dt>Child physical address after removal</dt>
              <dd>{{ i.legal.addressAfterRemoval ?? 'Not recorded' }}</dd>
              @if (i.legal.exitOn) {
                <dt>Removal ended</dt>
                <dd>{{ date(i.legal.exitOn) }}</dd>
              }
            </dl>
          </section>
        </div>
        <h3 class="h3">Judicial determination</h3>
        <div class="table-wrap" tabindex="0" role="region" aria-label="Court orders">
          <table class="results">
            <caption class="sr-only">
              Court orders
            </caption>
            <thead>
              <tr>
                <th scope="col">Order date</th>
                <th scope="col">Hearing date and judge</th>
                <th scope="col">Findings</th>
                <th scope="col">Next hearing</th>
              </tr>
            </thead>
            <tbody>
              @for (o of i.orders; track $index) {
                <tr>
                  <td>{{ date(o.orderedOn) }} · {{ codes.label('order-type', o.type) }}</td>
                  <td>{{ o.hearingOn ? date(o.hearingOn) : '—' }}{{ o.judge ? ' · ' + o.judge : '' }}</td>
                  <td>
                    CTW {{ finding(o.contraryToWelfare) }}; reasonable efforts to prevent removal
                    {{ finding(o.reasonableEffortsPrevent) }}; to finalise the permanency plan
                    {{ finding(o.reasonableEffortsPermanency) }}; best interest {{ finding(o.bestInterest) }}
                    @if (o.permanencyGoal) {
                      ; plan {{ codes.label('permanency-goal', o.permanencyGoal) }}
                    }
                  </td>
                  <td>{{ o.nextHearingOn ? date(o.nextHearingOn) : '—' }}</td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="4" class="ds-muted">No court orders recorded on the case.</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </div>
    </section>
    <section class="ds-card ds-banded block" aria-labelledby="st2-h">
      <header><h2 id="st2-h">Step 2 · AFDC relatedness: age and citizenship (from the person)</h2></header>
      <div class="ds-card-body">
        <dl class="ds-dl">
          <dt>Child</dt>
          <dd>{{ i.child.name }} ({{ i.child.personNumber }})</dd>
          <dt>Date of birth</dt>
          <dd>{{ i.child.birthDate ? date(i.child.birthDate) : 'Not recorded' }}</dd>
          <dt>Age of the child</dt>
          <dd>{{ i.child.age ?? '—' }}</dd>
          <dt>Is the child a US citizen?</dt>
          <dd>{{ i.child.usCitizen ? codes.label('yes-no-unknown', i.child.usCitizen) : 'Not recorded' }}</dd>
        </dl>
      </div>
    </section>
    <section class="ds-card ds-banded block" aria-labelledby="st3-h">
      <header>
        <h2 id="st3-h">Step 3 · Placement (placements and living arrangements in the period)</h2>
      </header>
      <div class="ds-card-body">
        <!-- Increment 188 (IVE-FC-73, FD 11 redetermination Placement): from the child's placement. -->
        @if (periodNo() > 0 && i.inCareTwelveMonths; as m) {
          <dl class="ds-dl">
            <dt>Has the child been in foster care for 12 months or more?</dt>
            <dd>
              {{ m.answer ? 'Yes' : 'No' }} (in care since {{ date(m.since) }}, as of {{ date(m.asOf) }})
            </dd>
          </dl>
        }
        <div class="table-wrap" tabindex="0" role="region" aria-label="Placements and living arrangements">
          <table class="results">
            <caption>
              Placements &amp; Living Arrangements
            </caption>
            <thead>
              <tr>
                <th scope="col">Placement/Living Type</th>
                <th scope="col">Type</th>
                <th scope="col">Is Living Arrangement same as Placement?</th>
                <th scope="col">Is Placement Reimbursable?</th>
                <th scope="col">Start Date</th>
                <th scope="col">End Date</th>
                <th scope="col">Provider</th>
                <th scope="col">Provider Address</th>
              </tr>
            </thead>
            <tbody>
              @for (p of i.placements; track $index) {
                <tr>
                  <td>{{ p.kind === 'living' ? 'Living' : 'Placement' }}</td>
                  <td>
                    {{
                      p.kind === 'living'
                        ? codes.label('living-arrangement-type', p.setting)
                        : codes.label('placement-setting', p.setting)
                    }}
                  </td>
                  <td>{{ p.sameAsPlacement ? 'Yes' : 'No' }}</td>
                  <td>{{ p.reimbursable ? 'Yes' : 'No' }}</td>
                  <td>{{ date(p.startOn) }}</td>
                  <td>{{ p.endOn ? date(p.endOn) : '—' }}</td>
                  <td>
                    {{ p.provider ? p.provider + (p.providerNumber ? ' - ' + p.providerNumber : '') : '—' }}
                  </td>
                  <td>{{ p.providerAddress ?? 'Not recorded' }}</td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="8" class="ds-muted">
                    No approved placement or living arrangement in the period.
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </div>
    </section>
  `,
})
export class IveStepsComponent {
  protected readonly codes = inject(CodeLabels);
  readonly inherited = input.required<IveInherited>();
  /** Increment 188: 0 = the initial determination; the 12-months question is the redetermination's. */
  readonly periodNo = input(0);
  protected readonly date = shortDate;
  protected finding(v: boolean | null): string {
    return v === null ? 'not addressed' : v ? 'yes' : 'no';
  }
}
