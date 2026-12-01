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
import { type SubsidyProgram, SubsidyRateApi, type SubsidyRateRail } from '../../core/api/subsidy-rate-api';
import { usd } from './subsidy-rate-ui';

/**
 * Increment 275: the rail widget of the rate periods, from real data only: the current monthly
 * amount and its daily rate (Q9), the current period's end and days left, the next renewal (the
 * day the next period is needed by) and the period waiting for approval. Hidden when the child has
 * no agreement or none of these facts. Reloads when `stamp` changes (the host reloaded its record).
 */
@Component({
  selector: 'ccwis-subsidy-rate-rail',
  imports: [RouterLink, SectionCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (shown(); as r) {
      <ds-section-card heading="Subsidy rate" dense>
        <dl class="ds-dl">
          @if (r.current; as c) {
            <dt>Current monthly amount</dt>
            <dd>{{ usd(c.monthlyCents) }}</dd>
            <dt>Daily rate (partial months)</dt>
            <dd>{{ usd(c.dailyCents) }}</dd>
            <dt>Current period</dt>
            <dd>
              {{ date(c.beginOn) }} to {{ date(c.endOn) }}
              <span [class]="'ds-pill tone-' + (c.daysLeft <= 60 ? 'warning' : 'neutral')"
                >{{ c.daysLeft }} {{ c.daysLeft === 1 ? 'day' : 'days' }} left</span
              >
            </dd>
          }
          @if (r.nextPeriodBy) {
            <dt>Next renewal</dt>
            <dd>New rate period needed by {{ date(r.nextPeriodBy) }}</dd>
          }
          @if (r.pending; as p) {
            <dt>Waiting for approval</dt>
            <dd>
              @if (link(); as l) {
                <a [routerLink]="l">{{ pendingText() }}</a>
              } @else {
                {{ pendingText() }}
              }
              @if (p.submittedAt) {
                <span class="ds-muted">Sent {{ when(p.submittedAt) }}</span>
              }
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
export class SubsidyRateRailComponent {
  private readonly api = inject(SubsidyRateApi);
  readonly caseId = input.required<string>();
  readonly childPersonId = input.required<string>();
  readonly program = input.required<SubsidyProgram>();
  /** Any value that changes when the host reloads (the rail fetches again). */
  readonly stamp = input<unknown>(null);
  /** Where the pending period opens (the rate step). */
  readonly link = input<readonly string[] | null>(null);

  private readonly rail = signal<SubsidyRateRail | null>(null);
  protected readonly date = shortDate;
  protected readonly when = shortDateTime;
  protected readonly usd = usd;
  protected readonly shown = computed(() => {
    const r = this.rail();
    return r && (r.current || r.nextPeriodBy || r.pending) ? r : null;
  });
  protected readonly pendingText = computed(() => {
    const p = this.rail()?.pending;
    if (!p) return '';
    const what = p.endEarly
      ? `Early end on ${shortDate(p.endOn)}`
      : `${usd(p.monthlyCents)} from ${shortDate(p.beginOn)}`;
    return `${what} · ${p.status === 'review' ? 'Review' : 'Incomplete, not sent'}`;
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
