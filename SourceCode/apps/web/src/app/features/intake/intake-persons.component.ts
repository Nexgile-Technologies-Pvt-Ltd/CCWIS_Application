import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AlertComponent, AvatarComponent, BadgeComponent, IconComponent } from '@ccwis/design/angular';
import { CcwisApi, type PersonSummary, type ReportView } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { ageText, CodeLabels, personName } from '../../shared/labels';
import { personIdOf } from '../../shared/person-id';
import { PersonFinderComponent } from '../../shared/person-finder.component';
import { type GroupPerson, PersonsGroupsComponent } from '../../shared/persons-groups.component';
import { IntakeAddPersonComponent, type NewPersonCriteria } from './intake-add-person.component';
import { relationshipMissing } from './relationship-reminder';

/**
 * Intake Persons Involved (increment 143; CJAMS video 1 f0014–f0028, video 3 f0021–f0028): the
 * people grouped Active In Household / Active Others / Inactive / Collateral with counts, and Quick
 * Person History. Adding a person asks for Person Role* (In Household / Other) and Role*; after the
 * save CJAMS's "Identify Active Persons" note says the person is listed under Inactive (nobody on an
 * intake has a program assignment yet).
 */
@Component({
  selector: 'ccwis-intake-persons',
  imports: [
    IconComponent,
    FormsModule,
    RouterLink,
    AlertComponent,
    AvatarComponent,
    BadgeComponent,
    PersonFinderComponent,
    PersonsGroupsComponent,
    IntakeAddPersonComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- Section 1: one message area. Errors and warnings first, then the saved note, then the step's
         instruction (the wizard projects it with the intro attribute). -->
    <div class="ds-msg-stack">
      @if (problem(); as p) {
        <ds-alert type="error" heading="That did not work" [reference]="p.reference">
          <p>{{ p.message }}</p>
        </ds-alert>
      }
      @if (identify() && unrelated()) {
        <!-- Video 1 f0014, f0089: the CJAMS reminder after a person is saved. -->
        <ds-alert type="warning" heading="Relationships">
          <p>
            Please establish relationships between the alleged victim(s) and the alleged maltreator(s) on the
            Relationships section.
          </p>
        </ds-alert>
      }
      @if (identify(); as who) {
        <ds-alert type="info" heading="Identify active persons">
          <p>
            {{ who }} saved. To view the saved record, go to the Inactive section. <strong>Note:</strong> the
            individuals without an active program assignment are listed in the Inactive section.
          </p>
          <button type="button" class="ds-btn small" (click)="identify.set('')">OK</button>
        </ds-alert>
      }
      <ng-content select="[intro]" />
    </div>
    <!-- Section 2: the people already on the report. -->
    <ccwis-persons-groups
      [people]="people()"
      label="Persons involved"
      idPrefix="intake-persons"
      [quickPersons]="report().quickPersons ?? []"
    >
      <ng-template let-gp>
        @if (participant(gp.personId); as p) {
          <div class="ds-person-row">
            <div class="ident">
              <ds-avatar [name]="name(p.person)" />
              <span class="who">
                <strong
                  ><a [routerLink]="['/app/persons', p.personId]">{{ name(p.person) }}</a></strong
                >
                <span class="ds-muted"
                  >{{ age(p.person?.birthDate) }} · Person ID {{ p.person ? personId(p.person) : '' }}</span
                >
                <span class="roles">
                  @for (r of p.roles; track r) {
                    <ds-badge
                      [tone]="
                        r === 'alleged-victim' ? 'info' : r === 'alleged-maltreator' ? 'warning' : 'neutral'
                      "
                      >{{ codes.label('participant-role', r) }}</ds-badge
                    >
                  }
                </span>
              </span>
            </div>
            <div class="controls">
              <span class="ds-field inline">
                <label [for]="'pr-' + p.id"
                  >Person role<span class="sr-only"> of {{ name(p.person) }}</span></label
                >
                <select
                  [id]="'pr-' + p.id"
                  [name]="'pr-' + p.id"
                  [value]="p.personRole ?? ''"
                  [disabled]="busy()"
                  (change)="setPersonRole(p.id, $any($event.target).value)"
                >
                  @if (!p.personRole) {
                    <option value="">Not recorded</option>
                  }
                  @for (o of codes.options('person-role'); track o.key) {
                    <option [value]="o.key">{{ o.label }}</option>
                  }
                </select>
              </span>
              <label class="ds-check hoh"
                ><input
                  type="checkbox"
                  [name]="'hoh-' + p.id"
                  [checked]="p.headOfHousehold"
                  [disabled]="busy()"
                  (change)="setHeadOfHousehold(p.id, $any($event.target).checked)"
                />
                Head of household<span class="sr-only"> {{ name(p.person) }}</span></label
              >
              <!-- CPS-005: a person can hold several roles; change them after the person is added. -->
              <button
                type="button"
                class="ds-btn small"
                [disabled]="busy()"
                [attr.aria-expanded]="editingRoles() === p.id"
                (click)="editRoles(p.id, p.roles)"
              >
                Edit roles<span class="sr-only"> of {{ name(p.person) }}</span>
              </button>
              <button
                type="button"
                class="ds-btn small remove danger"
                [disabled]="busy()"
                (click)="remove(p.id)"
              >
                Remove<span class="sr-only"> {{ name(p.person) }}</span>
              </button>
            </div>
            @if (editingRoles() === p.id) {
              <fieldset class="roles-edit">
                <legend class="ds-label">
                  Roles of {{ name(p.person) }} <span class="ds-req">(choose one or more)</span>
                </legend>
                <div class="roles-grid">
                  @for (r of codes.options('participant-role'); track r.key) {
                    <label class="ds-check"
                      ><input
                        type="checkbox"
                        [name]="'edit-role-' + p.id + '-' + r.key"
                        [(ngModel)]="draftRoles[r.key]"
                      />
                      {{ r.label }}</label
                    >
                  }
                </div>
                <div class="ds-row-actions">
                  <button
                    type="button"
                    class="ds-btn small primary"
                    [disabled]="busy() || !anyDraftRole()"
                    (click)="saveRoles(p.id)"
                  >
                    Save roles
                  </button>
                  <button type="button" class="ds-btn small" (click)="editingRoles.set(null)">Cancel</button>
                </div>
              </fieldset>
            }
          </div>
        }
      </ng-template>
    </ccwis-persons-groups>
    <!-- Section 3: search and add a person (the finder, then the role choice or the whole profile). -->
    <section class="ds-form-panel find" aria-labelledby="intake-persons-find-h">
      <h3 id="intake-persons-find-h" class="ds-form-panel-title">Search and add a person</h3>
      <p class="ds-muted desc">Search and add new family members involved in this case.</p>
      @if (pending(); as pp) {
        <fieldset class="roles-pick">
          <legend>Add {{ name(pp) }} to this report</legend>
          <fieldset class="plain">
            <legend class="ds-label">Person role <span class="ds-req">(required)</span></legend>
            @for (o of codes.options('person-role'); track o.key) {
              <label class="ds-check"
                ><input
                  type="radio"
                  name="pending-person-role"
                  [value]="o.key"
                  [(ngModel)]="pendingPersonRole"
                />
                {{ o.label }}</label
              >
            }
          </fieldset>
          <fieldset class="plain">
            <legend class="ds-label">Role <span class="ds-req">(required)</span></legend>
            @for (r of codes.options('participant-role'); track r.key) {
              <label class="ds-check"
                ><input type="checkbox" [name]="'role-' + r.key" [(ngModel)]="pendingRoles[r.key]" />
                {{ r.label }}</label
              >
            }
          </fieldset>
          <div class="ds-row-actions">
            <button type="button" class="ds-btn primary" (click)="add()" [disabled]="busy()">
              <ds-icon name="add" [size]="18" /> Add to report
            </button>
            <button type="button" class="ds-btn" (click)="pending.set(null)">Cancel</button>
          </div>
        </fieldset>
      } @else if (adding(); as criteria) {
        <ccwis-intake-add-person
          [report]="report()"
          [criteria]="criteria"
          (saved)="added($event)"
          (cancelled)="adding.set(null)"
        />
      } @else {
        <ccwis-person-finder [fullProfile]="true" (chosen)="choose($event)" (addNew)="adding.set($event)" />
      }
    </section>
  `,
  styles: `
    /* A person card: who they are (avatar, name, age and Person ID, role pills) on the left, and the
       card's controls in one aligned row on the right; the controls drop under the name when narrow. */
    .ds-person-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-3) var(--space-5);
      width: 100%;
    }
    .ident {
      display: flex;
      align-items: flex-start;
      gap: var(--space-3);
      flex: 1 1 18rem;
      min-width: 0;
    }
    .who {
      display: flex;
      flex-direction: column;
      gap: 0.125rem;
      min-width: 0;
    }
    .who strong {
      overflow-wrap: anywhere;
    }
    .who .ds-muted {
      font-size: var(--text-sm);
    }
    .roles {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-1);
      margin-top: var(--space-1);
    }
    .roles:empty {
      display: none;
    }
    .controls {
      display: grid;
      grid-template-columns: auto minmax(9rem, 11rem) auto auto auto;
      align-items: center;
      gap: var(--space-2) var(--space-4);
      margin-left: auto;
    }
    .inline {
      display: contents;
    }
    .inline label {
      margin: 0;
      font-size: var(--text-sm);
      font-weight: 700;
      white-space: nowrap;
    }
    .inline select {
      justify-self: stretch;
      width: 100%;
      max-width: none;
      min-height: var(--control-h);
      margin: 0;
    }
    .hoh {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      min-height: 1.5rem;
      margin: 0;
      white-space: nowrap;
      font-size: var(--text-sm);
    }
    .remove {
      min-height: 2rem;
      justify-self: end;
    }
    @media (max-width: 40rem) {
      .controls {
        grid-template-columns: auto minmax(0, 1fr);
        width: 100%;
        margin-left: 0;
        padding-top: var(--space-3);
        border-top: 1px solid var(--line-soft);
      }
    }
    /* CPS-005: the roles of a person on the report, edited under their card. */
    .roles-edit {
      flex-basis: 100%;
      margin: 0;
      padding: var(--space-3) var(--space-4);
      border: 1px solid var(--line);
      border-radius: var(--radius-md);
      background: var(--bg-alt);
      min-width: 0;
    }
    .roles-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 13rem), 1fr));
      gap: var(--space-1) var(--space-4);
      margin-bottom: var(--space-3);
    }
    /* Section 3: the titled search and add panel, clear of the people list. */
    ccwis-persons-groups {
      display: block;
      margin-bottom: var(--space-5);
    }
    .find > .desc {
      margin: calc(var(--space-2) * -1) 0 0;
      font-size: var(--text-sm);
    }
    .roles-pick {
      border: 1px solid var(--line);
      border-radius: var(--radius-md);
      background: var(--bg-alt);
      padding: var(--space-3) var(--space-4);
      margin: 0;
      min-width: 0;
    }
    .roles-pick > legend {
      padding: 0 var(--space-2);
      font-weight: 700;
    }
    fieldset.plain {
      border: 0;
      padding: 0;
      margin: 0 0 var(--space-3);
    }
  `,
})
export class IntakePersonsComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly report = input.required<ReportView>();
  /** The wizard is saving or reloading the report; edits wait. */
  readonly busy = input(false);
  /** Something changed; the page reloads the report. */
  readonly changed = output<string>();

  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly identify = signal('');
  protected readonly pending = signal<PersonSummary | null>(null);
  /** Increment 149: ADD NEW opens the whole profile with the search criteria carried in. */
  protected readonly adding = signal<NewPersonCriteria | null>(null);
  protected pendingRoles: Record<string, boolean> = {};
  /** CPS-005: the person whose roles are being changed, and the roles ticked so far. */
  protected readonly editingRoles = signal<string | null>(null);
  protected draftRoles: Record<string, boolean> = {};
  protected pendingPersonRole = '';
  protected readonly name = personName;
  protected readonly age = ageText;
  /** Increment 214 (Q8): the sequence Person ID. */
  protected readonly personId = personIdOf;

  protected readonly people = computed<GroupPerson[]>(() =>
    this.report().participants.map((p) => ({
      personId: p.personId,
      name: personName(p.person),
      roles: p.roles,
      personRole: p.personRole ?? null,
    })),
  );

  /** Video 1: the CJAMS relationships reminder after a person is saved. */
  protected readonly unrelated = computed(() => relationshipMissing(this.report()));

  constructor() {
    void this.codes.load('participant-role', 'person-role');
  }

  protected participant(personId: string) {
    return this.report().participants.find((p) => p.personId === personId);
  }

  protected choose(p: PersonSummary): void {
    this.pending.set(p);
    this.pendingRoles = {};
    this.pendingPersonRole = '';
  }

  protected async add(): Promise<void> {
    const p = this.pending();
    const roles = Object.keys(this.pendingRoles).filter((k) => this.pendingRoles[k]);
    if (!p) return;
    if (!this.pendingPersonRole || roles.length === 0) {
      this.problem.set({
        status: 422,
        message: !this.pendingPersonRole
          ? 'Choose the person role: in household or other.'
          : 'Choose at least one role for this person.',
        details: [],
        reference: '',
      });
      return;
    }
    await this.run(async () => {
      await this.api.addParticipant(this.report().id, {
        personId: p.id,
        roles,
        personRole: this.pendingPersonRole,
      });
      this.pending.set(null);
      this.identify.set(personName(p));
      return `${personName(p)} added.`;
    });
  }

  protected added(name: string): void {
    this.adding.set(null);
    this.identify.set(name);
    this.changed.emit(`${name} added.`);
  }

  protected setPersonRole(participantId: string, personRole: string): Promise<void> {
    return this.run(async () => {
      await this.api.setPersonRole(this.report().id, participantId, personRole, this.report().version);
      return 'Person role saved.';
    });
  }

  protected editRoles(participantId: string, roles: readonly string[]): void {
    if (this.editingRoles() === participantId) {
      this.editingRoles.set(null);
      return;
    }
    this.draftRoles = Object.fromEntries(roles.map((r) => [r, true]));
    this.editingRoles.set(participantId);
  }

  protected anyDraftRole(): boolean {
    return Object.values(this.draftRoles).some(Boolean);
  }

  protected saveRoles(participantId: string): Promise<void> {
    const roles = Object.keys(this.draftRoles).filter((k) => this.draftRoles[k]);
    return this.run(async () => {
      await this.api.setParticipantRoles(this.report().id, participantId, roles, this.report().version);
      this.editingRoles.set(null);
      return 'Roles saved.';
    });
  }

  protected setHeadOfHousehold(participantId: string, on: boolean): Promise<void> {
    return this.run(async () => {
      await this.api.setHeadOfHousehold(this.report().id, on ? participantId : null, this.report().version);
      return on ? 'Head of household set.' : 'Head of household cleared.';
    });
  }

  protected remove(participantId: string): Promise<void> {
    return this.run(async () => {
      await this.api.removeParticipant(this.report().id, participantId);
      return 'Person removed.';
    });
  }

  private async run(work: () => Promise<string>): Promise<void> {
    this.problem.set(null);
    try {
      this.changed.emit(await work());
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }
}
