import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent, IconComponent } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import type { ServiceCaseView } from '../../core/api/casework-types';
import { toProblem } from '../../core/api/api';
import { personName } from '../../shared/labels';

/** The CJAMS validation texts (In-Home Services video, 28m20s). */
export const PLAN_MESSAGES = {
  name: 'Please enter Service Plan Name (Format: Last Name Family Service Plan)',
  startOn: 'Please select Start Date',
  endOn: 'Please select End Date',
  people: 'Please select Persons Benefiting',
} as const;

/** Increment 236 (spec part B, B12): the banner and the plan name's hint, word for word. */
export const PLAN_TEXT = {
  cans: 'Please fill CANS-F/CANS assessment',
  nameHint: 'Last Name Family Service Plan',
} as const;

type Mode = '' | 'plan' | 'version';

/**
 * Increment 151 (CJAMS "Add Service Plan", v3 25m48s–28m20s, and "Version generation filters",
 * 32m30s): the first version asks the plan name (format Last Name Family Service Plan), its start
 * and end dates and the persons benefiting, with the CANS-F / CANS reminder; a later version asks
 * its own dates and persons benefiting, filled in from the last version.
 * Increment 236 (out-of-home spec part B, B12; gap Q-A12): ADD SERVICE PLAN adds another plan to
 * the case (Service Plan Name* with its hint, Start Date*, End Date*); Create New Service Plan
 * Version adds a version to the chosen plan, with Select Persons Benefiting* and Restricted /
 * UnRestricted.
 */
@Component({
  selector: 'ccwis-plan-start',
  imports: [FormsModule, AlertComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!mode()) {
      <div class="ds-row-actions">
        @if (canAddPlan()) {
          <button type="button" class="ds-btn" (click)="begin('plan')">
            <ds-icon name="add" [size]="18" /> Add service plan
          </button>
        }
        @if (canAddVersion()) {
          <button type="button" class="ds-btn" (click)="begin('version')">
            <ds-icon name="add" [size]="18" /> Create new service plan version
          </button>
        }
      </div>
    } @else {
      <form class="ds-stack start" (ngSubmit)="save()" novalidate aria-labelledby="sp-new-h">
        <h3 class="h3" id="sp-new-h">
          {{ mode() === 'plan' ? 'Add service plan' : 'Version generation filters' }}
        </h3>
        @if (mode() === 'plan') {
          <ds-alert type="warning">{{ text.cans }}</ds-alert>
        }
        @if (problem(); as e) {
          <p class="ds-error" role="alert">{{ e }}</p>
        }
        <div class="row">
          @if (mode() === 'plan') {
            <div class="ds-field">
              <label for="sp-name">Service Plan Name <span class="ds-req">(required)</span></label>
              <p class="ds-hint" id="sp-name-h">{{ text.nameHint }}</p>
              <input
                id="sp-name"
                name="spName"
                [placeholder]="text.nameHint"
                [(ngModel)]="draft.name"
                aria-describedby="sp-name-h sp-name-e"
              />
              @if (tried() && !draft.name.trim()) {
                <p class="ds-error" id="sp-name-e">{{ messages.name }}</p>
              }
            </div>
          }
          <div class="ds-field">
            <label for="sp-start">Start Date <span class="ds-req">(required)</span></label>
            <input id="sp-start" name="spStart" type="date" [(ngModel)]="draft.startOn" />
            @if (tried() && !draft.startOn) {
              <p class="ds-error">{{ messages.startOn }}</p>
            }
          </div>
          <div class="ds-field">
            <label for="sp-end">End Date <span class="ds-req">(required)</span></label>
            <input
              id="sp-end"
              name="spEnd"
              type="date"
              [min]="draft.startOn || null"
              [(ngModel)]="draft.endOn"
            />
            @if (tried() && !draft.endOn) {
              <p class="ds-error">{{ messages.endOn }}</p>
            }
          </div>
        </div>
        <fieldset class="people">
          <legend>
            {{ mode() === 'version' ? 'Select Persons Benefiting' : 'Persons Benefiting' }}
            <span class="ds-req">(required)</span>
          </legend>
          @for (m of case().members; track m.personId) {
            <label class="ds-check"
              ><input type="checkbox" [name]="'sp-p-' + m.personId" [(ngModel)]="draft.people[m.personId]" />
              {{ name(m.person) }}</label
            >
          }
          @if (tried() && !chosen().length) {
            <p class="ds-error">{{ messages.people }}</p>
          }
        </fieldset>
        @if (mode() === 'version') {
          <fieldset class="people">
            <legend>Restricted or UnRestricted</legend>
            <label class="ds-check"
              ><input type="radio" name="sp-restricted" [value]="false" [(ngModel)]="draft.restricted" />
              UnRestricted</label
            >
            <label class="ds-check"
              ><input type="radio" name="sp-restricted" [value]="true" [(ngModel)]="draft.restricted" />
              Restricted</label
            >
          </fieldset>
        }
        <div class="ds-row-actions">
          <button type="submit" class="ds-btn primary" [disabled]="busy()">Save</button>
          <button type="button" class="ds-btn" (click)="mode.set('')">Cancel</button>
        </div>
      </form>
    }
  `,
  styles: `
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem 1rem;
      align-items: flex-start;
    }
    .people {
      border: 0;
      padding: 0;
      margin: 0;
    }
  `,
})
export class PlanStartComponent {
  private readonly api = inject(CcwisApi);
  /** The case, its `plan` the chosen plan's latest version (increment 236). */
  readonly case = input.required<ServiceCaseView>();
  readonly canAddPlan = input(true);
  readonly canAddVersion = input(false);
  readonly changed = output<string>();

  protected readonly messages = PLAN_MESSAGES;
  protected readonly text = PLAN_TEXT;
  protected readonly name = personName;
  protected readonly mode = signal<Mode>('');
  protected readonly tried = signal(false);
  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  protected draft = {
    name: '',
    startOn: '',
    endOn: '',
    people: {} as Record<string, boolean>,
    restricted: false,
  };
  protected readonly chosen = signal<string[]>([]);

  protected begin(mode: Exclude<Mode, ''>): void {
    const last = mode === 'version' ? this.case().plan : null;
    const people = Object.fromEntries((last?.beneficiaryPersonIds ?? []).map((id) => [id, true]));
    this.draft = {
      name: '',
      startOn: last?.startOn ?? '',
      endOn: last?.endOn ?? '',
      people,
      restricted: false,
    };
    this.tried.set(false);
    this.problem.set('');
    this.mode.set(mode);
  }

  protected async save(): Promise<void> {
    const d = this.draft;
    const plan = this.mode() === 'plan';
    const people = Object.keys(d.people).filter((k) => d.people[k]);
    this.chosen.set(people);
    this.tried.set(true);
    if ((plan && !d.name.trim()) || !d.startOn || !d.endOn || !people.length) return;
    this.busy.set(true);
    this.problem.set('');
    try {
      await this.api.casework(`cases/${this.case().id}/plans`, {
        ...(plan
          ? { name: d.name.trim(), newPlan: true }
          : { seriesId: this.case().plan?.seriesId, restricted: d.restricted }),
        startOn: d.startOn,
        endOn: d.endOn,
        beneficiaryPersonIds: people,
      });
      this.mode.set('');
      this.changed.emit(plan ? 'Service plan created successfully.' : 'Service plan version created.');
    } catch (err) {
      const p = toProblem(err);
      this.problem.set([p.message, ...p.details.map((x) => x.message)].join(' '));
    } finally {
      this.busy.set(false);
    }
  }
}
