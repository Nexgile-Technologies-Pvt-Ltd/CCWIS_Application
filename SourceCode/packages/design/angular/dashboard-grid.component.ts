import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RailPanelComponent } from './rail-panel.component';

/**
 * Dashboard grid (increment 192, docs/design/ux-redesign-2026-11.md "Role dashboards"): the layout
 * every role dashboard shares.
 *
 * - `[kpis]`: the KPI tiles across the top (they drill into the shared grid);
 * - `[drill]`: the records behind the chosen tile, full width under the tiles;
 * - `[rail]`: the RIGHT column (product owner 2026-11-03), a complementary landmark with the due strip, trends and short lists;
 * - the default slot: the work queue and role panels.
 *
 * Increment 199: the rail is a `ds-rail-panel` with a collapse/expand button, so the work queue can
 * take the width (remembered per user on wide screens; collapsed by default below 80rem).
 * One column below 64rem; the rail then follows the work queue, which matters more on a phone.
 */
@Component({
  selector: 'ds-dashboard-grid',
  imports: [RailPanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="kpis"><ng-content select="[kpis]" /></div>
    <div class="drill"><ng-content select="[drill]" /></div>
    <div class="grid">
      <div class="work"><ng-content /></div>
      <ds-rail-panel class="rail" [label]="railLabel()"><ng-content select="[rail]" /></ds-rail-panel>
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .kpis:empty,
    .drill:empty {
      display: none;
    }
    .kpis,
    .drill {
      margin-bottom: var(--density-gap);
    }
    .grid {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(16rem, var(--rail-w, 19rem));
      grid-template-areas: 'work rail';
      gap: var(--density-gap);
      align-items: start;
      min-width: 0;
    }
    .work {
      grid-area: work;
      display: flex;
      flex-direction: column;
      gap: var(--density-gap);
      min-width: 0;
    }
    .rail {
      grid-area: rail;
      min-width: 0;
      width: 100%;
    }
    /* Collapsed beside the work queue, the rail is only its slim Show button: the column shrinks to
       it so the work queue takes the freed width. */
    @media (min-width: 64rem) {
      .grid:has(> .rail.collapsed) {
        grid-template-columns: minmax(0, 1fr) auto;
      }
      .rail.collapsed {
        width: var(--target-min);
      }
    }
    @media (max-width: 63.99rem) {
      .grid {
        grid-template-columns: minmax(0, 1fr);
        grid-template-areas: 'work' 'rail';
      }
    }
  `,
})
export class DashboardGridComponent {
  readonly railLabel = input<string>('At a glance');
}
