import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import {
  DonutCardComponent,
  type DonutSlice,
  type PriorityAlert,
  PriorityAlertsComponent,
} from '@ccwis/design/angular';
import { plural } from '../../../shared/list-figures';
import { jumpTo } from '../../../shared/section-jump';
import { UsefulLinksComponent } from '../../../shared/useful-links.component';
import type { OrgLevel, OrgUnit, StaffMember } from './org-units.api';

/**
 * Increment 260 (look kit): the organisation units page's rail, from the lists the page already
 * loads: staff without a team as a priority alert (it opens Staff and teams), units by level and
 * the agency's useful links. Figures show only once the lists have loaded.
 */
@Component({
  selector: 'ccwis-org-units-glance',
  imports: [DonutCardComponent, PriorityAlertsComponent, UsefulLinksComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ds-rail-stack">
      @if (ready()) {
        <ds-priority-alerts [alerts]="alerts()" (chosen)="jump($event)" />
        <ds-donut-card
          heading="Units by level"
          label="Organisation units by level"
          unit="Units"
          [slices]="byLevel()"
        />
      }
      <ccwis-useful-links />
    </div>
  `,
})
export class OrgUnitsGlanceComponent {
  readonly units = input.required<readonly OrgUnit[]>();
  readonly levels = input.required<readonly OrgLevel[]>();
  readonly staff = input.required<readonly StaffMember[]>();
  /** False until the lists have loaded. */
  readonly ready = input(false);
  protected readonly jump = jumpTo;
  protected readonly alerts = computed<PriorityAlert[]>(() => {
    const n = this.staff().filter((s) => !s.homeUnitId).length;
    return n
      ? [
          {
            key: 'ou-staff-h',
            title: 'Staff without a team',
            detail: `${plural(n, 'staff member')} to put in a team.`,
          },
        ]
      : [];
  });
  protected readonly byLevel = computed<DonutSlice[]>(() =>
    this.levels()
      .map((l) => ({
        key: l.key,
        label: l.label,
        count: this.units().filter((u) => u.level === l.key).length,
        tone: 'info' as const,
      }))
      .filter((s) => s.count > 0),
  );
}
