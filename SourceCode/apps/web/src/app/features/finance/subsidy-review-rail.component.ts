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
import { RouterLink } from '@angular/router';
import { SectionCardComponent, shortDate, shortDateTime } from '@ccwis/design/angular';
import type { SubsidyProgram } from '../../core/api/subsidy-rate-api';
import { SubsidyReviewApi, type SubsidyReviewRail } from '../../core/api/subsidy-review-api';
import { reviewStatus } from './subsidy-review-ui';

/**
 * Increment 277: the rail widget of the annual reviews, from real data only: the next review due
 * (the agreement's anniversary, overdue flagged), the last decided review and the review waiting
 * for approval. Hidden when there is none of these. Reloads when `stamp` changes.
 */
@Component({
  selector: 'ccwis-subsidy-review-rail',
  imports: [RouterLink, SectionCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (shown(); as r) {
      <ds-section-card heading="Annual review" dense>
        <dl class="ds-dl">
          @if (r.nextDueOn) {
            <dt>Next review due</dt>
            <dd>
              {{ date(r.nextDueOn) }}
              @if (r.overdue) {
                <span class="ds-pill tone-warning">Overdue</span>
              }
            </dd>
          }
          @if (r.last; as l) {
            <dt>Last review</dt>
            <dd>
              {{ date(l.reviewOn) }}
              <span [class]="'ds-pill tone-' + status(l.status).tone">{{ status(l.status).text }}</span>
            </dd>
          }
          @if (r.pending; as p) {
            <dt>{{ p.status === 'review' ? 'Waiting for approval' : 'In progress' }}</dt>
            <dd>
              @if (link(); as l) {
                <a [routerLink]="l">Review of {{ date(p.reviewOn) }}</a>
              } @else {
                Review of {{ date(p.reviewOn) }}
              }
              <span class="ds-muted">{{
                p.submittedAt ? 'Sent ' + when(p.submittedAt) : status(p.status).text
              }}</span>
            </dd>
          }
        </dl>
      </ds-section-card>
    }
  `,
  styles: `
    :host {
      display: contents;
    }
    dd .ds-muted {
      display: block;
    }
  `,
})
export class SubsidyReviewRailComponent {
  private readonly api = inject(SubsidyReviewApi);
  readonly caseId = input.required<string>();
  readonly childPersonId = input.required<string>();
  readonly program = input.required<SubsidyProgram>();
  /** Any value that changes when the host reloads (the rail fetches again). */
  readonly stamp = input<unknown>(null);
  /** Where the waiting review opens (the review step). */
  readonly link = input<readonly string[] | null>(null);

  private readonly rail = signal<SubsidyReviewRail | null>(null);
  protected readonly date = shortDate;
  protected readonly when = shortDateTime;
  protected readonly status = reviewStatus;
  protected readonly shown = computed(() => {
    const r = this.rail();
    return r && (r.nextDueOn || r.last || r.pending) ? r : null;
  });

  constructor() {
    effect(() => {
      const args = [this.caseId(), this.childPersonId(), this.program()] as const;
      this.stamp();
      untracked(() => void this.load(...args));
    });
  }

  private async load(caseId: string, child: string, program: SubsidyProgram): Promise<void> {
    try {
      this.rail.set((await this.api.forCase(caseId, child, program)).rail);
    } catch {
      // The rail is a convenience: the step shows the problem.
      this.rail.set(null);
    }
  }
}
