import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AvatarComponent, IconComponent } from '@ccwis/design/angular';
import type { WorkerLoad } from '../../core/api/ccwis-api';
import { activeCases, standardBar, standardText } from './workload-labels';

/**
 * Mockups 2026-11-06 (My Team, Team Overview): "Team Workload by Member". Per member the initials,
 * the name (their workload page, where a case is reassigned), active cases, overdue (a red pill
 * when any), due soon and the caseload against the agency's standard as a bar with its words
 * (never colour alone). The mockup's "On track" share has no source per member; the bar shows the
 * share of the caseload standard instead. "View all team members" opens the Workload tab.
 */
@Component({
  selector: 'ccwis-team-members-card',
  imports: [AvatarComponent, IconComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="ds-card card" aria-labelledby="tm-h">
      <header><h2 id="tm-h">Team Workload by Member</h2></header>
      <div class="body">
        @if (workers().length) {
          <div class="wrap" role="region" aria-label="Team workload by member" tabindex="0">
            <table>
              <caption class="sr-only">
                Team workload by member
              </caption>
              <thead>
                <tr>
                  <th scope="col">Team member</th>
                  <th scope="col" class="num">Active cases</th>
                  <th scope="col" class="num">Overdue</th>
                  <th scope="col" class="num">Due soon</th>
                  <th scope="col">Caseload against standard</th>
                </tr>
              </thead>
              <tbody>
                @for (w of shown(); track w.userId) {
                  <tr>
                    <td data-label="Team member">
                      <span class="who">
                        <ds-avatar [name]="w.displayName" [small]="true" />
                        <a [routerLink]="['/app/work/workload', w.userId]">{{ w.displayName }}</a>
                      </span>
                    </td>
                    <td data-label="Active cases" class="num">{{ active(w) }}</td>
                    <td data-label="Overdue" class="num">
                      @if (w.overdue) {
                        <span class="ds-pill tone-error">{{ w.overdue }}</span>
                      } @else {
                        0
                      }
                    </td>
                    <td data-label="Due soon" class="num">{{ w.dueSoon }}</td>
                    <td data-label="Caseload against standard">
                      <span class="load">
                        @if (bar(w); as b) {
                          <span class="track" aria-hidden="true"
                            ><span [class]="'fill tone-' + b.tone" [style.width.%]="b.width"></span
                          ></span>
                        }
                        <span class="words">{{ words(w) }}</span>
                      </span>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="ds-muted">{{ empty() }}</p>
        }
        <button type="button" class="all" (click)="viewAll.emit()">
          View all team members<ds-icon name="chevron_right" [size]="18" />
        </button>
      </div>
    </section>
  `,
  styles: `
    .card > header {
      padding: var(--space-3) var(--space-4);
    }
    .body {
      padding: 0 var(--space-4) var(--space-3);
    }
    .wrap {
      overflow-x: auto;
      border: 1px solid var(--line);
      border-radius: var(--radius-md);
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: var(--text-sm);
    }
    th,
    td {
      text-align: left;
      padding: var(--space-2) var(--space-3);
      border-bottom: 1px solid var(--line-soft);
      vertical-align: middle;
    }
    th {
      font-size: var(--text-xs);
      line-height: 1.3;
      color: var(--muted);
      background: var(--surface-sunken);
      border-bottom: 1px solid var(--line);
      vertical-align: bottom;
    }
    tbody tr:last-child td {
      border-bottom: 0;
    }
    tbody tr:hover td {
      background: var(--hover);
    }
    .num {
      text-align: center;
    }
    .who {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      font-weight: 600;
      white-space: nowrap;
    }
    .load {
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
      min-width: 8rem;
    }
    .track {
      width: 100%;
      max-width: 9rem;
      height: 0.5rem;
      border-radius: var(--radius-pill);
      background: var(--surface-sunken);
      border: 1px solid var(--border);
      overflow: hidden;
    }
    .fill {
      display: block;
      height: 100%;
      background: var(--muted);
    }
    .fill.tone-success {
      background: var(--success);
    }
    .fill.tone-warning {
      background: var(--warning);
    }
    .words {
      font-size: var(--text-xs);
      white-space: nowrap;
    }
    .all {
      display: inline-flex;
      align-items: center;
      gap: 0.2rem;
      margin-top: var(--space-3);
      padding: 0;
      font: inherit;
      font-weight: 600;
      color: var(--link);
      background: none;
      border: 0;
      text-decoration: underline;
      cursor: pointer;
    }
    @media (max-width: 47.99rem) {
      thead {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
      }
      table,
      tbody,
      tr,
      td {
        display: block;
      }
      tr {
        padding: var(--space-2) var(--space-3);
        border-bottom: 1px solid var(--line-soft);
      }
      tbody tr:last-child {
        border-bottom: 0;
      }
      td,
      td.num {
        border: 0;
        padding: 0.2rem 0;
        text-align: left;
      }
      td[data-label]:not(:first-child)::before {
        content: attr(data-label) ': ';
        font-weight: 700;
      }
    }
  `,
})
export class TeamMembersCardComponent {
  readonly workers = input.required<readonly WorkerLoad[]>();
  readonly empty = input('No one in this team carries intake, CPS or service case work.');
  /** How many members the overview lists; the Workload tab lists every one. */
  readonly limit = input(8);
  readonly viewAll = output<void>();
  protected readonly shown = computed(() => this.workers().slice(0, this.limit()));
  protected readonly active = activeCases;
  protected readonly bar = standardBar;
  protected readonly words = standardText;
}
