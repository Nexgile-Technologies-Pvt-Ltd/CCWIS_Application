import { ChangeDetectionStrategy, Component, computed, inject, type OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  AlertComponent,
  DashboardGridComponent,
  IconComponent,
  KpiRowComponent,
  PageHeaderComponent,
  type StripItem,
} from '@ccwis/design/angular';
import { type ApiProblem, toProblem } from '../../../core/api/api';
import { OrgUnitsGlanceComponent } from './org-units-glance.component';
import { OrgLevelsComponent } from './org-levels.component';
import {
  type OrgLevel,
  type OrgUnit,
  type OrgUnitLevel,
  OrgUnitsApi,
  type StaffMember,
  areaPath,
  unitPath,
} from './org-units.api';
import { StaffPhoneComponent, type StaffPhoneChange } from './staff-phone.component';

/**
 * Organisation units (increment 111; product owner 2026-10-19: state, region, county, team/unit).
 * The administrator builds the hierarchy and puts each user in their team; assignment lists then
 * show each worker's team. The levels are the agency's own (increment 133, the Levels card).
 * Increment 260 (look kit): header drawing, KPI row, banded cards and the rail (units by level,
 * staff without a team as a priority alert that opens Staff and teams, useful links).
 */
@Component({
  selector: 'ccwis-org-units',
  imports: [
    IconComponent,
    PageHeaderComponent,
    AlertComponent,
    FormsModule,
    OrgLevelsComponent,
    DashboardGridComponent,
    KpiRowComponent,
    OrgUnitsGlanceComponent,
    StaffPhoneComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-page-header
      title="Organisation units"
      subtitle="The state, regions, counties and teams your staff belong to."
      [crumbs]="[{ label: 'Administration', link: '/app/admin' }, { label: 'Organisation units' }]"
      art="family"
    />
    <div aria-live="polite">
      @if (notice()) {
        <ds-alert type="success">{{ notice() }}</ds-alert>
      }
    </div>
    @if (problem(); as p) {
      <ds-alert type="error" heading="That did not work" [reference]="p.reference">{{ p.message }}</ds-alert>
    }
    <!-- Increment 197: the structure at a glance. -->
    <!-- Increment 199: figures only once the list has loaded (a failure is not zero). -->
    <ds-dashboard-grid railLabel="Organisation at a glance">
      @if (listed()) {
        <ds-kpi-row kpis fit label="Structure at a glance" [tiles]="glance()" />
      }
      <ccwis-org-units-glance
        rail
        [units]="units()"
        [levels]="levels()"
        [staff]="staff()"
        [ready]="listed()"
      />

      <section class="ds-card ds-banded" aria-labelledby="ou-structure-h">
        <header><h2 id="ou-structure-h">Structure</h2></header>
        <div class="ds-card-body">
          @if (!units().length) {
            <p class="ds-muted">No units yet. Start with the state.</p>
          }
          <ul class="tree">
            @for (row of rows(); track row.unit.id) {
              <li [style.margin-left.rem]="row.depth * 1.5">
                @if (editing() === row.unit.id) {
                  <form class="inline" (ngSubmit)="rename(row.unit)">
                    <label [for]="'rn-' + row.unit.id" class="sr-only"
                      >New name for {{ row.unit.name }}</label
                    >
                    <input
                      [id]="'rn-' + row.unit.id"
                      name="rename"
                      [(ngModel)]="newName"
                      required
                      maxlength="120"
                    />
                    <button type="submit" class="ds-btn small primary" [disabled]="busy()">Save name</button>
                    <button type="button" class="ds-btn small" (click)="editing.set(null)">Cancel</button>
                  </form>
                } @else {
                  <strong>{{ row.unit.name }}</strong>
                  <span class="ds-muted">
                    · {{ levelLabel(row.unit.level) }}{{ row.unit.code ? ' ' + row.unit.code : '' }} ·
                    {{ members(row.unit.id) }} staff</span
                  >
                  <button type="button" class="ds-btn small" (click)="startRename(row.unit)">
                    Rename<span class="sr-only"> {{ row.unit.name }}</span>
                  </button>
                  <button
                    type="button"
                    class="ds-btn small danger"
                    (click)="remove(row.unit)"
                    [disabled]="busy()"
                  >
                    Remove<span class="sr-only"> {{ row.unit.name }}</span>
                  </button>
                }
              </li>
            }
          </ul>

          <form class="add" (ngSubmit)="create()">
            <fieldset>
              <legend>Add a unit</legend>
              <div class="ds-field">
                <label for="ou-parent">Belongs to</label>
                <select
                  id="ou-parent"
                  name="parent"
                  [(ngModel)]="draft.parentId"
                  (ngModelChange)="draft.level = ''"
                >
                  <option [ngValue]="null">Nothing (a state)</option>
                  @for (u of units(); track u.id) {
                    <option [ngValue]="u.id">{{ path(u.id) }}</option>
                  }
                </select>
              </div>
              <div class="ds-field">
                <label for="ou-level">Level <span class="ds-req">(required)</span></label>
                <select id="ou-level" name="level" [(ngModel)]="draft.level" required>
                  <option value="">Choose a level…</option>
                  @for (l of levelsFor(draft.parentId); track l) {
                    <option [value]="l">{{ levelLabel(l) }}</option>
                  }
                </select>
              </div>
              <div class="ds-field">
                <label for="ou-name">Unit name <span class="ds-req">(required)</span></label>
                <input id="ou-name" name="name" [(ngModel)]="draft.name" required maxlength="120" />
              </div>
              <button
                type="submit"
                class="ds-btn primary"
                [disabled]="busy() || !draft.level || !draft.name.trim()"
              >
                <ds-icon name="add" [size]="18" /> Add the unit
              </button>
            </fieldset>
          </form>
        </div>
      </section>

      <ccwis-org-levels [levels]="levels()" (saved)="levelsSaved($event)" />

      <section class="ds-card ds-banded" aria-labelledby="ou-staff-h">
        <header><h2 id="ou-staff-h">Staff and teams</h2></header>
        <div class="ds-card-body">
          <div class="table-wrap">
            <table class="staff">
              <caption class="sr-only">
                Each user's team
              </caption>
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Roles</th>
                  <th scope="col">Team or unit</th>
                  <th scope="col">Work phone</th>
                  <th scope="col">Access</th>
                </tr>
              </thead>
              <tbody>
                @for (s of staff(); track s.id) {
                  <tr>
                    <th scope="row">{{ s.displayName }}</th>
                    <td>{{ s.roles.join(', ') || '—' }}</td>
                    <td>
                      <label [for]="'home-' + s.id" class="sr-only">Team for {{ s.displayName }}</label>
                      <select
                        [id]="'home-' + s.id"
                        [ngModel]="s.homeUnitId"
                        (ngModelChange)="setHome(s, $event)"
                        [disabled]="busy()"
                      >
                        <option [ngValue]="null">Not set</option>
                        @for (u of units(); track u.id) {
                          <option [ngValue]="u.id">{{ teamPath(u.id) }}</option>
                        }
                      </select>
                    </td>
                    <!-- Increment 222 (Q12): the optional work phone that assessments pre-fill. -->
                    <td><ccwis-staff-phone [member]="s" [busy]="busy()" (save)="setPhone(s, $event)" /></td>
                    <!-- Increment 190 (KIN-32): their open cases go to the supervisor / next supervisor. -->
                    <td>
                      @if (deactivating() === s.id) {
                        <button
                          type="button"
                          class="ds-btn small primary"
                          [disabled]="busy()"
                          (click)="deactivate(s)"
                        >
                          Confirm: deactivate<span class="sr-only"> {{ s.displayName }}</span>
                        </button>
                        <button type="button" class="ds-btn small" (click)="deactivating.set(null)">
                          Keep
                        </button>
                      } @else {
                        <button
                          type="button"
                          class="ds-btn small"
                          [disabled]="busy()"
                          (click)="deactivating.set(s.id)"
                        >
                          Deactivate<span class="sr-only"> {{ s.displayName }}</span>
                        </button>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </ds-dashboard-grid>
  `,
  styleUrl: './org-units.component.css',
})
export class OrgUnitsComponent implements OnInit {
  private readonly api = inject(OrgUnitsApi);
  protected readonly units = signal<OrgUnit[]>([]);
  protected readonly levels = signal<OrgLevel[]>([]);
  protected readonly staff = signal<StaffMember[]>([]);
  protected readonly busy = signal(false);
  protected readonly notice = signal('');
  /** Increment 199: the list loaded, so its figures are real (not zeros after a failure). */
  protected readonly listed = signal(false);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly editing = signal<string | null>(null);
  /** Increment 197: units, levels, staff and staff with no team, from the lists already loaded. */
  protected readonly glance = computed<StripItem[]>(() => {
    const noTeam = this.staff().filter((s) => !s.homeUnitId).length;
    return [
      { key: 'u', label: 'Units in the structure', value: this.units().length, icon: 'groups' },
      { key: 'l', label: 'Agency levels', value: this.levels().length, icon: 'list' },
      { key: 's', label: 'Staff members', value: this.staff().length, icon: 'person' },
      {
        key: 'n',
        label: 'Staff without a team',
        value: noTeam,
        tone: noTeam ? 'warning' : 'success',
        icon: noTeam ? 'warning' : 'check_circle',
      },
    ];
  });
  protected newName = '';
  protected draft: { parentId: string | null; level: OrgUnitLevel | ''; name: string } = {
    parentId: null,
    level: '',
    name: '',
  };

  /** The tree flattened in order, each unit with its depth. */
  protected readonly rows = computed(() => {
    const out: { unit: OrgUnit; depth: number }[] = [];
    const walk = (parentId: string | null, depth: number) => {
      for (const u of this.units().filter((x) => x.parentId === parentId)) {
        out.push({ unit: u, depth });
        walk(u.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  });

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  protected path = (id: string) => unitPath(this.units(), id);
  /** Increment 262: the staff team picker names a unit from the county down. */
  protected teamPath = (id: string) => areaPath(this.units(), this.levels(), id);
  protected members = (id: string) => this.staff().filter((s) => s.homeUnitId === id).length;

  /** The top level has no parent; any other unit sits below a higher level (the agency's levels). */
  protected levelsFor(parentId: string | null): OrgUnitLevel[] {
    const keys = this.levels().map((l) => l.key);
    if (!parentId) return keys.slice(0, 1);
    const parent = this.units().find((u) => u.id === parentId);
    return parent ? keys.slice(keys.indexOf(parent.level) + 1) : [];
  }
  protected levelLabel = (key: string) => this.levels().find((l) => l.key === key)?.label ?? key;
  protected levelsSaved(levels: OrgLevel[]): void {
    this.levels.set(levels);
    this.notice.set('Levels saved.');
  }

  protected startRename(u: OrgUnit): void {
    this.newName = u.name;
    this.editing.set(u.id);
  }

  protected create = () =>
    this.run(async () => {
      if (!this.draft.level) return;
      await this.api.create({
        name: this.draft.name.trim(),
        level: this.draft.level,
        parentId: this.draft.parentId,
      });
      const added = this.draft.name.trim();
      this.draft = { parentId: this.draft.parentId, level: '', name: '' };
      return `${added} added.`;
    });

  protected rename = (u: OrgUnit) =>
    this.run(async () => {
      await this.api.rename(u.id, this.newName.trim(), u.version);
      this.editing.set(null);
      return `${u.name} renamed to ${this.newName.trim()}.`;
    });

  protected remove = (u: OrgUnit) =>
    this.run(async () => {
      await this.api.remove(u.id);
      return `${u.name} removed.`;
    });

  /** Increment 190 (KIN-32): the user whose deactivation waits for confirmation. */
  protected readonly deactivating = signal<string | null>(null);
  protected deactivate = (s: StaffMember) =>
    this.run(async () => {
      const { handedOn } = await this.api.setStatus(s.id, 'suspended', s.version);
      this.deactivating.set(null);
      return `${s.displayName} is deactivated. ${handedOn} open case(s) handed on to a supervisor.`;
    });

  protected setHome = (s: StaffMember, unitId: string | null) =>
    this.run(async () => {
      await this.api.setHomeUnit(s.id, unitId, s.version);
      return unitId ? `${s.displayName} is now in ${this.path(unitId)}.` : `${s.displayName} has no team.`;
    });

  protected setPhone = (s: StaffMember, change: StaffPhoneChange) =>
    this.run(async () => {
      await this.api.setPhone(s.id, change, s.version);
      return change.phone
        ? `${s.displayName}'s work phone is saved.`
        : `${s.displayName}'s work phone is cleared.`;
    });

  private async load(): Promise<void> {
    const [units, staff, levels] = await Promise.all([this.api.units(), this.api.staff(), this.api.levels()]);
    this.levels.set(levels);
    this.units.set(units);
    this.staff.set(staff);
    this.listed.set(true);
  }

  private async run(work: () => Promise<string | undefined>): Promise<void> {
    this.busy.set(true);
    this.problem.set(null);
    this.notice.set('');
    try {
      const message = await work();
      await this.load();
      if (message) this.notice.set(message);
    } catch (err) {
      this.problem.set(toProblem(err));
      await this.load().catch(() => undefined);
    } finally {
      this.busy.set(false);
    }
  }
}
