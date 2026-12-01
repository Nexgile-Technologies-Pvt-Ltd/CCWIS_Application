import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  KpiStripComponent,
  SectionCardComponent,
  shortDateTime,
  type StripItem,
} from '@ccwis/design/angular';
import type { ApprovalFigures } from './approval-figures';

/**
 * Increment 197: "Decisions at a glance", a rail widget for the supervisor's workspace and the
 * approval queue: how many decisions wait, how many are named to you, how many are past due, the
 * count by type and the longest wait. It names no item, so it never repeats a link of the queue.
 */
@Component({
  selector: 'ccwis-approvals-glance',
  imports: [RouterLink, KpiStripComponent, SectionCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-section-card [heading]="heading()" dense>
      @if (queueLink()) {
        <a actions routerLink="/app/work/approvals">Review the queue</a>
      }
      <ds-kpi-strip stacked label="Decision figures" [items]="items()" />
      @if (figures().byGroup.length) {
        <h3 class="sub">By type</h3>
        <ul class="types">
          @for (g of figures().byGroup; track g.key) {
            <li>
              <span>{{ g.label }}</span
              ><span class="n">{{ g.count }}</span>
            </li>
          }
        </ul>
      }
      @if (figures().oldest; as o) {
        <p class="oldest">
          <strong>Longest wait:</strong> {{ o.waited }}, {{ o.what }} (submitted {{ when(o.submittedAt) }})
        </p>
      } @else {
        <p class="oldest ds-muted">No one is waiting for a decision.</p>
      }
    </ds-section-card>
  `,
  styles: `
    .sub {
      font-size: var(--text-sm);
      margin: var(--space-3) 0 var(--space-1);
    }
    .types {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .types li {
      display: flex;
      justify-content: space-between;
      gap: var(--space-2);
      padding: var(--space-1) 0;
      border-bottom: 1px solid var(--border);
      font-size: var(--text-sm);
    }
    .types li:last-child {
      border-bottom: 0;
    }
    .n {
      font-weight: 700;
    }
    .oldest {
      margin: var(--space-3) 0 0;
      font-size: var(--text-sm);
    }
  `,
})
export class ApprovalsGlanceComponent {
  readonly figures = input.required<ApprovalFigures>();
  readonly heading = input('Decisions at a glance');
  /** Show the link to the approval queue (the workspace); the queue itself leaves it out. */
  readonly queueLink = input(false);
  protected readonly when = shortDateTime;
  protected readonly items = computed<StripItem[]>(() => {
    const f = this.figures();
    return [
      { key: 'w', label: 'Decisions waiting', value: f.waiting, tone: 'info', icon: 'verified_user' },
      { key: 'm', label: 'Named to you', value: f.assignedToMe, tone: 'neutral', icon: 'person' },
      {
        key: 'o',
        label: 'Past due',
        value: f.overdue,
        tone: f.overdue ? 'error' : 'success',
        icon: f.overdue ? 'error' : 'check_circle',
      },
      // Increment 202 (A-12): only when the 24-hour rule flags something (real data, no zero tile).
      ...(f.fast.flagged
        ? [
            {
              key: 'f',
              label: 'Need a 24-hour decision',
              value: f.fast.flagged,
              tone: f.fast.late ? ('error' as const) : ('warning' as const),
              icon: f.fast.late ? 'error' : 'alarm',
              hint: f.fast.late ? `${f.fast.late} overdue` : 'None overdue',
            },
          ]
        : []),
    ];
  });
}
