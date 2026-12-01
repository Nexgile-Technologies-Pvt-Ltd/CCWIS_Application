import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  kitTone,
  type RecentItem,
  RecentActivityComponent,
  SectionCardComponent,
  shortDate,
  shortDateTime,
} from '@ccwis/design/angular';
import type { GapStepsView } from '../../core/api/guardianship-types';
import { SubsidyRateRailComponent } from '../finance/subsidy-rate-rail.component';
import { SubsidyReviewRailComponent } from '../finance/subsidy-review-rail.component';
import { SubsidyChangeRailComponent } from '../finance/subsidy-change-rail.component';
import { SubsidySuspensionRailComponent } from '../finance/subsidy-suspension-rail.component';
import { agreementStatus } from './gap-agreement-review.component';
import { gapStepRoute, stepStatusText } from './guardianship-steps';

/**
 * Increment 268 (the analysis's Guardianship rail): the planning page's widgets, only from the
 * steps API: the step checklist with each status; key dates (plan approved, with the guardian since
 * and the months against the requirement, the court's order of custody and guardianship, the child's
 * date of birth and 18th birthday); approvals waiting for this guardianship; recent activity. A card
 * or row without data is not drawn. The agreement's dates, the current rate, the next annual review
 * and an active suspension come with increments 274-278.
 */
@Component({
  selector: 'ccwis-guardianship-rail',
  imports: [
    RouterLink,
    RecentActivityComponent,
    SectionCardComponent,
    SubsidyRateRailComponent,
    SubsidyReviewRailComponent,
    SubsidySuspensionRailComponent,
    SubsidyChangeRailComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let v = view();
    <div class="ds-rail-stack">
      <!-- Increment 276 (GAP3-18…3-20): active from the guardianship start, after the first approved rate. -->
      @if (v.activeOn) {
        <ds-section-card heading="Guardianship assistance" dense>
          <dl class="ds-dl">
            <dt>Status</dt>
            <dd>
              <span class="ds-pill tone-success">Active since {{ date(v.activeOn) }}</span>
            </dd>
            <dt>Program</dt>
            <dd>Guardianship assistance from {{ date(v.activeOn) }}; out of home ended that day</dd>
          </dl>
        </ds-section-card>
      }
      <ds-section-card heading="Planning steps" dense>
        <ol class="steps">
          @for (s of v.steps; track s.key) {
            @let st = status(s);
            <li>
              <a [routerLink]="route(s.key)">{{ s.order }}. {{ s.label }}</a>
              <span [class]="'ds-pill tone-' + tone(st.tone)">{{ st.text }}</span>
            </li>
          }
        </ol>
      </ds-section-card>

      @if (hasDates()) {
        <ds-section-card heading="Key dates" dense>
          <dl class="ds-dl">
            @if (v.rail.planApprovedOn) {
              <dt>Permanency plan approved</dt>
              <dd>{{ date(v.rail.planApprovedOn) }}</dd>
            }
            @if (v.rail.withGuardianSince) {
              <dt>Placed with the guardian</dt>
              <dd>
                {{ date(v.rail.withGuardianSince) }}
                <span [class]="'ds-pill tone-' + (enoughMonths() ? 'success' : 'warning')"
                  >{{ v.rail.monthsWithGuardian }} of {{ v.rail.monthsRequired }} months</span
                >
              </dd>
            }
            @if (v.rail.courtOrderOn) {
              <dt>Custody and guardianship order</dt>
              <dd>{{ date(v.rail.courtOrderOn) }}</dd>
            }
            @if (v.rail.child?.birthDate; as born) {
              <dt>Child's date of birth</dt>
              <dd>{{ date(born) }}{{ v.rail.child?.age !== null ? ' · age ' + v.rail.child?.age : '' }}</dd>
            }
            @if (v.rail.child?.turns18On; as at18) {
              <dt>Turns 18</dt>
              <dd>{{ date(at18) }}</dd>
            }
          </dl>
        </ds-section-card>
      }

      <!-- Increment 274: the guardianship agreement's status and dates (D3: start = the court order). -->
      @if (v.rail.agreement; as a) {
        <ds-section-card heading="Guardianship agreement" dense>
          <dl class="ds-dl">
            <dt>Status</dt>
            <dd>
              <span [class]="'ds-pill tone-' + agreementTone(a.status)">{{ agreementStatus(a.status) }}</span>
            </dd>
            <dt>Start</dt>
            <dd>{{ a.startOn ? date(a.startOn) : 'When the custody and guardianship order is recorded' }}</dd>
            @if (a.endOn) {
              <dt>End</dt>
              <dd>{{ date(a.endOn) }}</dd>
            }
          </dl>
          <a [routerLink]="route('agreement')">Open the agreement</a>
        </ds-section-card>
      }

      <!-- Increment 275: current rate, daily rate, next renewal and the rate waiting for approval. -->
      <ccwis-subsidy-rate-rail
        [caseId]="v.caseId"
        [childPersonId]="v.childPersonId"
        program="guardianship"
        [stamp]="v"
        [link]="route('subsidy-rate')"
      />

      <!-- Increment 277: next annual review due, the last review and the review waiting for approval. -->
      <ccwis-subsidy-review-rail
        [caseId]="v.caseId"
        [childPersonId]="v.childPersonId"
        program="guardianship"
        [stamp]="v"
        [link]="route('annual-review')"
      />

      <!-- Increment 278: payments paused (active suspension and days) and the suspension waiting. -->
      <ccwis-subsidy-suspension-rail
        [caseId]="v.caseId"
        [childPersonId]="v.childPersonId"
        program="guardianship"
        [stamp]="v"
        [link]="route('suspension')"
      />

      <!-- Increment 279: the extended end, the last switch and the change waiting for approval. -->
      <ccwis-subsidy-change-rail
        [caseId]="v.caseId"
        [childPersonId]="v.childPersonId"
        program="guardianship"
        [stamp]="v"
        [link]="route('agreement')"
      />

      @if (v.rail.pending.length) {
        <ds-section-card heading="Waiting for approval" dense>
          <ul class="plain">
            @for (p of v.rail.pending; track $index) {
              <li>
                <a [routerLink]="route(p.step)">{{ p.label }}</a>
                <span class="ds-muted"
                  >Sent {{ when(p.submittedAt) }}{{ p.assignedTo ? ' · to ' + p.assignedTo : '' }}</span
                >
              </li>
            }
          </ul>
        </ds-section-card>
      }

      @if (v.rail.decisions?.length) {
        <!-- Increment 269 (GAP1-28, GAP1-29): the supervisor's decisions, with the reason. -->
        <ds-section-card heading="Approval history" dense>
          <ul class="plain">
            @for (d of v.rail.decisions; track $index) {
              <li>
                <span
                  ><a [routerLink]="route(d.step)">{{ d.label }}</a>
                  <span [class]="'ds-pill tone-' + (d.outcome === 'approved' ? 'success' : 'warning')">{{
                    d.outcome === 'approved' ? 'Approved' : 'Denied'
                  }}</span></span
                >
                <span class="ds-muted">{{ when(d.at) }}{{ d.by ? ' · ' + d.by : '' }}</span>
                @if (d.note) {
                  <span class="ds-muted">Reason: {{ d.note }}</span>
                }
              </li>
            }
          </ul>
        </ds-section-card>
      }

      @if (activity().length) {
        <ds-recent-activity variant="timeline" heading="Recent activity" [items]="activity()" />
      }
    </div>
  `,
  styles: `
    :host {
      display: contents;
    }
    .steps,
    .plain {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: var(--space-2);
    }
    .steps li {
      display: flex;
      justify-content: space-between;
      gap: var(--space-2);
      align-items: baseline;
      flex-wrap: wrap;
    }
    .plain li {
      display: grid;
    }
  `,
})
export class GuardianshipRailComponent {
  readonly view = input.required<GapStepsView>();
  protected readonly status = stepStatusText;
  protected readonly tone = kitTone;
  protected readonly date = shortDate;
  protected readonly when = shortDateTime;
  protected readonly agreementStatus = agreementStatus;
  protected agreementTone(s: string): string {
    return s === 'approved' ? 'success' : s === 'denied' ? 'warning' : s === 'review' ? 'info' : 'neutral';
  }
  protected readonly enoughMonths = computed(
    () => (this.view().rail.monthsWithGuardian ?? 0) >= this.view().rail.monthsRequired,
  );
  protected readonly hasDates = computed(() => {
    const r = this.view().rail;
    return Boolean(r.planApprovedOn || r.withGuardianSince || r.courtOrderOn || r.child?.birthDate);
  });
  protected readonly activity = computed<RecentItem[]>(() =>
    this.view().rail.activity.map((a, i) => ({
      key: `${i}`,
      title: a.event,
      // A date without a time is shown as a date (video defect D19).
      detail: [a.at.length === 10 ? this.date(a.at) : this.when(a.at), a.by].filter(Boolean).join(' · '),
    })),
  );

  protected route(step: GapStepsView['steps'][number]['key']): string[] {
    const v = this.view();
    return gapStepRoute(v.caseId, v.guardianshipId, step);
  }
}
