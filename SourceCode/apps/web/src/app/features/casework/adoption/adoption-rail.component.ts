import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import {
  IconComponent,
  type RecentItem,
  RecentActivityComponent,
  SectionCardComponent,
  shortDate,
} from '@ccwis/design/angular';
import type { AdoptionStepperView } from '../../../core/api/adoption-types';
import { SubsidyRateRailComponent } from '../../finance/subsidy-rate-rail.component';
import { stopStatus } from './adoption-stops';
import { subsidyStatus, subsidyTabRoute } from './adoption-subsidy';
import { approvalStatus, subStepStatus } from './planning-steps';

/**
 * Increment 280: the adoption planning page's right rail, from the page's own reads only: the stops
 * with their status, parental rights per parent with the legally-free date, the current placement
 * (pre-adoptive or not, since when), the pending approvals and the adoption's recent activity. A card
 * without data is not shown.
 */
@Component({
  selector: 'ccwis-adoption-rail',
  imports: [IconComponent, RecentActivityComponent, SectionCardComponent, SubsidyRateRailComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let v = view();
    <ds-section-card heading="Adoption planning steps" dense>
      <ol class="steps">
        @for (s of v.stops; track s.key) {
          <li [class.done]="s.done">
            <button type="button" class="link" (click)="open.emit(s.key)">
              {{ s.order }}. {{ s.label }}
            </button>
            <span class="ds-muted">
              @if (s.done) {
                <ds-icon name="check_circle" [size]="16" />
              }
              {{ status(s) }}</span
            >
          </li>
        }
      </ol>
    </ds-section-card>

    @if (v.pendingApprovals.length) {
      <ds-section-card heading="Pending approvals" dense [count]="v.pendingApprovals.length">
        <ul class="plain">
          @for (p of v.pendingApprovals; track p.kind) {
            <li>
              <button type="button" class="link" (click)="open.emit(p.stop)">{{ p.label }}</button>
              <span class="ds-pill tone-warning">Waiting for the supervisor</span>
            </li>
          }
        </ul>
      </ds-section-card>
    }

    @if (v.planning; as pl) {
      <!-- Increment 281: the planning sub-steps and the approval. -->
      <ds-section-card heading="Adoption planning" dense>
        <ul class="plain">
          @for (s of pl.subSteps; track s.key) {
            <li>
              <button type="button" class="link" (click)="openSub.emit(s.key)">{{ s.label }}</button>
              <span class="ds-muted">
                @if (s.complete) {
                  <ds-icon name="check_circle" [size]="16" />
                }
                {{ subStatus(s) }}</span
              >
            </li>
          }
        </ul>
        @if (pl.approval.status !== 'none') {
          <p class="ds-muted">Approval status: {{ approval(pl) }}</p>
        }
      </ds-section-card>
      @if (pl.aca; as a) {
        <ds-section-card heading="Applicable child assessment" dense>
          <dl class="ds-dl">
            <dt>Current status</dt>
            <dd>{{ a.statusLabel }}</dd>
            @if (a.decisionLabel) {
              <dt>Applicability decision</dt>
              <dd>{{ a.decisionLabel }}</dd>
            }
            @if (a.approvedByName) {
              <dt>Approved by</dt>
              <dd>{{ a.approvedByName }}</dd>
            }
          </dl>
        </ds-section-card>
      }
    }

    @if (v.subsidy; as sb) {
      <!-- Increment 282: the adoption subsidy agreement and its current rate (hidden without them). -->
      <ds-section-card heading="Adoption subsidy" dense>
        <dl class="ds-dl">
          <dt>Approval status</dt>
          <dd>{{ subsidy(sb.status) }}</dd>
          <dt>Agreement</dt>
          <dd>
            {{ sb.startOn ? date(sb.startOn) : 'No start date' }} to {{ sb.endOn ? date(sb.endOn) : '—' }}
          </dd>
        </dl>
        <button type="button" class="link" (click)="open.emit('adoption-subsidy')">
          Open the adoption subsidy
        </button>
      </ds-section-card>
      <ccwis-subsidy-rate-rail
        [caseId]="v.caseId"
        [childPersonId]="v.childPersonId"
        program="adoption"
        [stamp]="v"
        [link]="ratesLink()"
      />
    }

    @if (v.parents.length) {
      <ds-section-card heading="Parental rights" dense>
        <dl class="ds-dl">
          @for (p of v.parents; track p.personId) {
            <dt>{{ p.name }}</dt>
            <dd>
              @if (p.rights; as r) {
                {{ r.effectiveOn ? 'TPR ' + date(r.effectiveOn) : 'TPR recorded' }}
                @if (r.appealed) {
                  <span class="ds-pill tone-warning">Under appeal</span>
                }
              } @else {
                Not recorded
              }
            </dd>
          }
          <dt>Legally free</dt>
          <dd>
            @if (v.legallyFreeOn) {
              Since {{ date(v.legallyFreeOn) }}
            } @else {
              Not yet
            }
          </dd>
        </dl>
      </ds-section-card>
    }

    @if (v.placement; as p) {
      <ds-section-card heading="Current placement" dense>
        <dl class="ds-dl">
          @if (p.providerName) {
            <dt>Provider</dt>
            <dd>{{ p.providerName }}</dd>
          }
          <dt>Pre-adoptive home</dt>
          <dd>
            @if (p.preAdoptive) {
              Yes
            } @else {
              <span class="ds-pill tone-warning">No</span>
            }
          </dd>
          <dt>Placed since</dt>
          <dd>{{ date(p.startOn) }} ({{ p.months }} month{{ p.months === 1 ? '' : 's' }})</dd>
        </dl>
      </ds-section-card>
    }

    @if (offSteps().length) {
      <ds-section-card heading="Agency adoption steps" dense>
        <p class="ds-muted">Not required by your agency:</p>
        <ul class="plain">
          @for (x of offSteps(); track x.key) {
            <li>{{ x.label }}</li>
          }
        </ul>
      </ds-section-card>
    }

    @if (activity().length) {
      <ds-recent-activity heading="Recent activity" variant="timeline" [items]="activity()" />
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: 0.75rem;
    }
    .steps,
    .plain {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 0.5rem;
    }
    .steps li {
      display: grid;
    }
    .link {
      background: none;
      border: 0;
      padding: 0;
      min-height: 24px;
      color: var(--link, var(--primary));
      text-decoration: underline;
      cursor: pointer;
      text-align: left;
      font: inherit;
    }
  `,
})
export class AdoptionRailComponent {
  readonly view = input.required<AdoptionStepperView>();
  readonly activity = input<readonly RecentItem[]>([]);
  /** A stop picked in the rail. */
  readonly open = output<string>();
  /** Increment 281: a planning sub-step picked in the rail. */
  readonly openSub = output<string>();
  protected readonly subStatus = subStepStatus;
  protected readonly approval = approvalStatus;
  protected readonly date = shortDate;
  protected readonly status = stopStatus;
  protected readonly subsidy = subsidyStatus;
  protected readonly ratesLink = computed(() => subsidyTabRoute(this.view().caseId, this.view().id, 'rates'));
  protected readonly offSteps = computed(() => this.view().extraSteps.filter((x) => !x.on));
}
