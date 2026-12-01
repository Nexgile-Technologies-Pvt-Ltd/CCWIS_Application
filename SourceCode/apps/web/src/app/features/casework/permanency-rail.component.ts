import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { SectionCardComponent, shortDate } from '@ccwis/design/angular';
import { CcwisApi, type PermanencyPlanView, type ServiceCaseView } from '../../core/api/ccwis-api';
import { agencyToday } from '../../core/session/session.service';
import { CodeLabels, statusOf } from '../../shared/labels';
import { daysBetween } from './ooh-rail';
import { latestPlans } from './permanency-proceed';

const STATUS: Record<string, string> = {
  draft: 'Draft',
  submitted: 'Waiting for the supervisor',
  returned: 'Rejected: returned for changes',
  approved: 'Current plan',
  superseded: 'Replaced',
  ended: 'Ended',
};

/**
 * Increment 265 (the analysis's Permanency rail): while the Permanency section is open, one card
 * per child with that child's latest plan, from the plans the section reads: the plan and its
 * status with the approver, the review due date with the overdue days, the TPR status per parent
 * (court parental rights) and the days in care (the latest removal's start). Every row shows only
 * when it has data; a failed or forbidden read shows nothing.
 */
@Component({
  selector: 'ccwis-permanency-rail',
  imports: [SectionCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (p of cards(); track p.id) {
      <ds-section-card [heading]="'Permanency: ' + p.childName" dense>
        <dl class="ds-dl">
          <dt>Plan</dt>
          <dd>
            {{ codes.label('permanency-goal', p.primaryGoal) }}
            @if (p.concurrentGoal) {
              <span class="ds-muted"
                >(concurrent {{ codes.label('permanency-goal', p.concurrentGoal) }})</span
              >
            }
          </dd>
          <dt>Status</dt>
          <dd>
            <span [class]="'ds-pill tone-' + statusOf(p.status).tone">{{ status(p.status) }}</span>
            @if (p.status !== 'submitted' && p.decidedByName) {
              <span class="ds-muted"> · decided by {{ p.decidedByName }}</span>
            }
          </dd>
          @if (p.reviewDueOn) {
            <dt>Plan review due</dt>
            <dd>
              {{ date(p.reviewDueOn) }}
              @if (p.reviewOverdueDays) {
                <span class="ds-pill tone-error">{{ p.reviewOverdueDays }} days overdue</span>
              }
            </dd>
          }
          @if (p.parent1Name && p.tpr) {
            <dt>Parental rights: {{ p.parent1Name }}</dt>
            <dd>{{ rights(p.tpr.parent1) }}</dd>
          }
          @if (p.parent2Name && p.tpr) {
            <dt>Parental rights: {{ p.parent2Name }}</dt>
            <dd>{{ rights(p.tpr.parent2) }}</dd>
          }
          @if (p.removalDate) {
            <dt>Time in care</dt>
            <dd>{{ inCare(p.removalDate) }} days, since {{ date(p.removalDate) }}</dd>
          }
        </dl>
      </ds-section-card>
    }
  `,
  styles: `
    :host {
      display: contents;
    }
  `,
})
export class PermanencyRailComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<ServiceCaseView>();
  protected readonly plans = signal<PermanencyPlanView[]>([]);
  protected readonly cards = computed(() =>
    latestPlans(this.plans()).filter((p) => !['superseded'].includes(p.status)),
  );
  protected readonly date = shortDate;
  protected readonly statusOf = statusOf;
  private seq = 0;

  constructor() {
    void this.codes.load('permanency-goal', 'tpr-status');
    // Reload with the case: a change on the Permanency section reloads the case view, then this.
    effect(() => {
      const c = this.case();
      untracked(() => void this.load(c.id));
    });
  }

  protected status(key: string): string {
    return STATUS[key] ?? key;
  }

  protected rights(r: { status: string; effectiveOn: string | null } | null): string {
    if (!r) return 'Not terminated';
    const label = this.codes.label('tpr-status', r.status);
    return r.effectiveOn ? `${label} on ${this.date(r.effectiveOn)}` : label;
  }

  protected inCare(removalDate: string): number {
    return Math.max(0, daysBetween(removalDate, agencyToday()));
  }

  private async load(caseId: string): Promise<void> {
    const mine = ++this.seq;
    try {
      const plans = await this.api.permanency(caseId);
      if (mine === this.seq) this.plans.set(plans);
    } catch {
      if (mine === this.seq) this.plans.set([]);
    }
  }
}
