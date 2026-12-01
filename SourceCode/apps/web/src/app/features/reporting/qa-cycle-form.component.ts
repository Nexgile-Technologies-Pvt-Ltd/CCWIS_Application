import { ChangeDetectionStrategy, Component, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent, IconComponent } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';

const EMPTY = {
  name: '',
  caseType: '',
  programArea: '',
  status: 'open' as 'open' | 'any' | 'closed',
  openedFrom: '',
  periodFrom: '',
  periodTo: '',
  sampleSize: 10,
  /** Q52-1 (increment 63): stratify the sample; increment 163 adds the team. */
  strata: '' as '' | 'program-area' | 'case-type' | 'county' | 'team',
};

/**
 * A new QA review cycle (increments 52, 63, 163): the period under review, the cases to sample from
 * (case type, program area, open or closed) and the sample size, one random sample or the same
 * number from each group. The instrument is the agency's current one, fixed with the cycle.
 */
@Component({
  selector: 'ccwis-qa-cycle-form',
  imports: [IconComponent, FormsModule, AlertComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="ds-card block" (ngSubmit)="create()">
      <div class="ds-card-body">
        <fieldset class="ds-form-group">
          <legend><ds-icon name="verified" [size]="20" />New review cycle</legend>
          @if (problem(); as p) {
            <ds-alert type="error" heading="The cycle was not created" [reference]="p.reference">
              @for (d of p.details; track $index) {
                <p>{{ d.message }}</p>
              } @empty {
                <p>{{ p.message }}</p>
              }
            </ds-alert>
          }
          <div class="ds-field">
            <label for="qa-name">Name</label>
            <input id="qa-name" name="name" maxlength="200" [(ngModel)]="draft.name" />
          </div>
          <div class="ds-field">
            <label for="qa-pfrom">Period under review from</label>
            <input id="qa-pfrom" name="pfrom" type="date" [(ngModel)]="draft.periodFrom" />
          </div>
          <div class="ds-field">
            <label for="qa-pto">Period under review to</label>
            <input id="qa-pto" name="pto" type="date" [(ngModel)]="draft.periodTo" />
            <p class="ds-hint">Cases open at some time in the period. Leave both empty for any time.</p>
          </div>
          <div class="ds-field">
            <label for="qa-type">Case type</label>
            <select id="qa-type" name="type" [(ngModel)]="draft.caseType">
              <option value="">All case types</option>
              <option value="in-home">In-home services</option>
              <option value="child-protection">Child protection</option>
            </select>
          </div>
          <div class="ds-field">
            <label for="qa-program">Program area</label>
            <select id="qa-program" name="program" [(ngModel)]="draft.programArea">
              <option value="">All program areas</option>
              <option value="in-home-services">In-home services</option>
              <option value="child-protection">Child protection</option>
              <option value="out-of-home">Out of home</option>
              <option value="adoption">Adoption</option>
            </select>
          </div>
          <div class="ds-field">
            <label for="qa-status">Cases</label>
            <select id="qa-status" name="status" [(ngModel)]="draft.status">
              <option value="open">Open cases</option>
              <option value="closed">Closed cases (closed in the period)</option>
              <option value="any">Open and closed cases</option>
            </select>
          </div>
          <div class="ds-field">
            <label for="qa-from">Opened on or after</label>
            <input id="qa-from" name="from" type="date" [(ngModel)]="draft.openedFrom" />
          </div>
          <div class="ds-field">
            <label for="qa-strata">Groups</label>
            <select id="qa-strata" name="strata" [(ngModel)]="draft.strata">
              <option value="">One random sample</option>
              <option value="program-area">The same number from each program area</option>
              <option value="case-type">The same number from each case type</option>
              <option value="county">The same number from each county</option>
              <option value="team">The same number from each team</option>
            </select>
          </div>
          <div class="ds-field">
            <label for="qa-size">{{ draft.strata ? 'Cases per group' : 'Sample size' }}</label>
            <input id="qa-size" name="size" type="number" min="1" [(ngModel)]="draft.sampleSize" />
          </div>
          <button
            type="submit"
            class="ds-btn primary"
            [disabled]="busy() || draft.name.trim().length < 3 || !draft.sampleSize"
          >
            Create the cycle
          </button>
        </fieldset>
      </div>
    </form>
  `,
  styleUrl: '../finance/finance.css',
  // Phase 2: the form reads as a framed card: the legend is the card title over a divider, the fields
  // sit in a responsive grid and the action has its own row.
  styles: `
    :host {
      display: block;
    }
    :host > form > .ds-card-body {
      padding: 0;
    }
    :host > form > .ds-card-body > fieldset {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 15rem), 1fr));
      gap: var(--space-3) var(--space-4);
      align-items: start;
      min-width: 0;
      margin: 0;
      padding: 0 var(--space-4) var(--space-4);
      border: 0;
    }
    :host > form > .ds-card-body > fieldset > legend {
      float: left;
      grid-column: 1 / -1;
      width: calc(100% + 2 * var(--space-4));
      margin: 0 calc(-1 * var(--space-4)) var(--space-1);
      padding: var(--space-3) var(--space-4);
      min-height: 3.25rem;
      display: flex;
      align-items: center;
      border-bottom: 1px solid var(--line-soft);
      background: var(--surface);
      font-size: var(--text-lg);
      font-weight: 700;
      color: var(--text);
    }
    :host > form > .ds-card-body > fieldset > :is(ds-alert, .ds-btn) {
      grid-column: 1 / -1;
    }
    :host > form > .ds-card-body > fieldset > .ds-btn {
      justify-self: start;
    }
    :host > form > .ds-card-body > fieldset > .ds-field {
      margin: 0;
      min-width: 0;
    }
    :host > form > .ds-card-body > fieldset > .ds-field :is(input, select) {
      width: 100%;
      max-width: none;
    }
  `,
})
export class QaCycleFormComponent {
  private readonly api = inject(CcwisApi);
  readonly created = output<void>();
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected draft = { ...EMPTY };

  protected create = async () => {
    this.problem.set(null);
    this.busy.set(true);
    try {
      const d = this.draft;
      await this.api.reportingPost('qa/cycles', {
        name: d.name,
        sampleSize: Number(d.sampleSize),
        ...(d.periodFrom ? { periodFrom: d.periodFrom } : {}),
        ...(d.periodTo ? { periodTo: d.periodTo } : {}),
        criteria: {
          caseTypes: d.caseType ? [d.caseType] : [],
          status: d.status,
          ...(d.programArea ? { programAreas: [d.programArea] } : {}),
          ...(d.openedFrom ? { openedFrom: d.openedFrom } : {}),
          ...(d.strata ? { strata: { by: d.strata, perGroup: Number(d.sampleSize) } } : {}),
        },
      });
      this.draft = { ...EMPTY };
      this.created.emit();
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  };
}
