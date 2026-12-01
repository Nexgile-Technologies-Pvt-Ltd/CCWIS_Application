import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SectionCardComponent, type StripItem } from '@ccwis/design/angular';
import type { WorkerLoad } from '../../core/api/ccwis-api';
import { FigureStripComponent } from './figure-strip.component';
import { teamFigures } from './home-figures';

/**
 * Increment 197: "Team at a glance" on the supervisor's workspace rail, from the workload view
 * (GET /work/workload, increment 165): people, over the caseload standard, overdue and due soon,
 * and the busiest members with their share of the standard. Only for holders of
 * `workflow.workload.read`; it hides itself when the workload cannot be read.
 */
@Component({
  selector: 'ccwis-team-glance',
  imports: [RouterLink, FigureStripComponent, SectionCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (workers(); as w) {
      <ds-section-card heading="Team at a glance" dense>
        <a actions routerLink="/app/work/workload">Team workload</a>
        <ccwis-figure-strip label="Team figures" [items]="items()" />
        @if (figures().busiest.length) {
          <h3 class="sub">Busiest</h3>
          <ul class="busy">
            @for (b of figures().busiest; track b.userId) {
              <li>
                <a [routerLink]="['/app/work/workload', b.userId]">{{ b.name }}</a>
                <span class="ds-muted"
                  >{{ b.load }}{{ b.overdue ? ' · ' + b.overdue + ' past due' : '' }}</span
                >
              </li>
            }
          </ul>
        } @else {
          <p class="ds-muted none">No one in your team carries open work.</p>
        }
      </ds-section-card>
    }
  `,
  styles: `
    .sub {
      font-size: var(--text-sm);
      margin: var(--space-3) 0 var(--space-1);
    }
    .busy {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .busy li {
      display: flex;
      flex-direction: column;
      gap: 0.1rem;
      padding: var(--space-2) 0;
      border-bottom: 1px solid var(--line-soft);
      font-size: var(--text-sm);
    }
    .busy li:last-child {
      border-bottom: 0;
    }
    .busy a {
      font-weight: 700;
    }
    .none {
      margin: var(--space-3) 0 0;
      font-size: var(--text-sm);
    }
  `,
})
export class TeamGlanceComponent {
  /** Increment 252: read once by the Workspace (the director's tile counts the same rows); null hides the card. */
  readonly workers = input<readonly WorkerLoad[] | null>(null);
  protected readonly figures = computed(() => teamFigures(this.workers() ?? []));
  protected readonly items = computed<StripItem[]>(() => {
    const f = this.figures();
    return [
      { key: 'p', label: 'People', value: f.people, tone: 'info', icon: 'groups' },
      {
        key: 's',
        label: 'Over standard',
        value: f.overStandard,
        tone: f.overStandard ? 'warning' : 'success',
        icon: f.overStandard ? 'warning' : 'check_circle',
      },
      {
        key: 'o',
        label: 'Items past due',
        value: f.overdue,
        tone: f.overdue ? 'error' : 'success',
        icon: f.overdue ? 'error' : 'check_circle',
      },
      { key: 'd', label: 'Due soon', value: f.dueSoon, tone: 'neutral', icon: 'schedule' },
    ];
  });
}
