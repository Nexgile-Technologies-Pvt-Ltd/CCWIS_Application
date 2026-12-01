import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent, IconComponent, shortDate, shortDateTime } from '@ccwis/design/angular';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { LivingArrangementApi } from '../../core/api/living-arrangement-api';
import type { ServiceCaseView } from '../../core/api/ccwis-api';
import type { HealthPassportView } from '../../core/api/health-passport-types';
import { CodeLabels, personName } from '../../shared/labels';
import { passportOptions, type PassportOption } from './health-passport';

/**
 * Increment 229 (spec part B, B7 "Health Passport"): whether the child's health passport was given
 * to the caregiver of one of the child's placements or living arrangements, and when. The grid
 * shows CHILD'S PLACEMENT / PROVIDED? / DATE; the family worker records a new answer.
 */
@Component({
  selector: 'ccwis-health-passport',
  imports: [IconComponent, FormsModule, AlertComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h3 class="h3" id="hp-h">Health passport</h3>
    @if (problem(); as p) {
      <ds-alert type="error" heading="That did not work" [reference]="p.reference">
        <p>{{ p.message }}</p>
        @for (d of p.details; track $index) {
          <p>{{ d.message }}</p>
        }
      </ds-alert>
    }
    <div aria-live="polite">
      @if (notice()) {
        <p class="ds-success">{{ notice() }}</p>
      }
    </div>
    <div class="table-wrap" tabindex="0" role="region" aria-label="Health passports">
      <table class="ds-table placements">
        <caption>
          Health passports
        </caption>
        <thead>
          <tr>
            <th scope="col">Child</th>
            <th scope="col">Child's placement</th>
            <th scope="col">Provided?</th>
            <th scope="col">Date</th>
          </tr>
        </thead>
        <tbody>
          @for (r of rows(); track r.id) {
            <tr>
              <td>{{ childName(r.childPersonId) }}</td>
              <td>{{ subjectLabel(r) }}</td>
              <td>{{ r.provided === 'yes' ? 'Yes' : 'No' }}</td>
              <td>{{ date(r.providedOn) }}</td>
            </tr>
          } @empty {
            <tr>
              <td colspan="4" class="ds-muted">No health passport recorded.</td>
            </tr>
          }
        </tbody>
      </table>
    </div>
    @if (canWork()) {
      <form class="sub" (ngSubmit)="save()">
        <fieldset class="ds-form-panel ds-form-group">
          <legend><ds-icon name="medical_services" [size]="20" />Record the health passport</legend>
          <div class="ds-field">
            <label for="hp-child">Child <span class="ds-req">(required)</span></label>
            <select
              id="hp-child"
              name="hpchild"
              [(ngModel)]="form.childPersonId"
              (ngModelChange)="form.subject = ''"
            >
              <option value="">Choose a child…</option>
              @for (m of children(); track m.personId) {
                <option [value]="m.personId">{{ name(m.person) }}</option>
              }
            </select>
          </div>
          <div class="ds-field">
            <label for="hp-subject"
              >Select Child's placement/living arrangement <span class="ds-req">(required)</span></label
            >
            <p class="ds-hint" id="hp-subject-h">
              Placement name or living arrangement type, provider or caregiver name, end date and time.
            </p>
            <select
              id="hp-subject"
              name="hpsubject"
              aria-describedby="hp-subject-h"
              [(ngModel)]="form.subject"
            >
              <option value="">Choose…</option>
              @for (o of options(); track o.value) {
                <option [value]="o.value">{{ o.label }}</option>
              }
            </select>
          </div>
          <fieldset class="answer">
            <legend>
              Health Passport Provided to Child's Caregiver? <span class="ds-req">(required)</span>
            </legend>
            <label class="ds-check"
              ><input type="radio" name="hpprovided" value="yes" [(ngModel)]="form.provided" /> Yes</label
            >
            <label class="ds-check"
              ><input type="radio" name="hpprovided" value="no" [(ngModel)]="form.provided" /> No</label
            >
          </fieldset>
          <div class="ds-field">
            <label for="hp-date">Date <span class="ds-req">(required)</span></label>
            <input id="hp-date" type="date" name="hpdate" [(ngModel)]="form.providedOn" />
          </div>
          <button type="submit" class="ds-btn" [disabled]="busy() || !complete()">
            Save the health passport
          </button>
        </fieldset>
      </form>
    }
  `,
  styleUrl: './removals-section.component.css',
})
export class HealthPassportComponent {
  private readonly living = inject(LivingArrangementApi);
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<ServiceCaseView>();
  readonly canWork = input(false);
  /** Bump to load the answers again (after the host saves something). */
  readonly reload = input(0);

  protected readonly rows = signal<HealthPassportView[]>([]);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  protected readonly name = personName;
  protected readonly children = computed(() => this.case().members.filter((m) => m.roles.includes('child')));
  private readonly allOptions = computed<PassportOption[]>(() =>
    passportOptions(this.case(), (t, k) => this.codes.label(t, k), shortDateTime),
  );
  protected form = blank();
  protected options(): PassportOption[] {
    return this.allOptions().filter((o) => o.childPersonId === this.form.childPersonId);
  }

  constructor() {
    effect(() => {
      const id = this.case().id;
      this.reload();
      void this.load(id);
    });
  }

  protected childName(id: string): string {
    return this.name(this.case().members.find((m) => m.personId === id)?.person);
  }
  protected subjectLabel(r: HealthPassportView): string {
    return (
      this.allOptions().find((o) => o.value === `${r.subjectType}:${r.subjectId}`)?.label ??
      'A record no longer listed'
    );
  }
  protected complete(): boolean {
    const f = this.form;
    return !!f.childPersonId && !!f.subject && !!f.provided && !!f.providedOn;
  }

  protected async save(): Promise<void> {
    const f = this.form;
    const [subjectType, subjectId] = f.subject.split(':') as [
      'casework.placement' | 'casework.living-arrangement',
      string,
    ];
    this.problem.set(null);
    this.notice.set('');
    this.busy.set(true);
    try {
      await this.living.recordHealthPassport(this.case().id, {
        childPersonId: f.childPersonId,
        subjectType,
        subjectId,
        provided: f.provided as 'yes' | 'no',
        providedOn: f.providedOn,
      });
      this.form = blank();
      this.notice.set('Health passport saved.');
      await this.load(this.case().id);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }

  private async load(caseId: string): Promise<void> {
    try {
      this.rows.set(await this.living.healthPassports(caseId));
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }
}

function blank() {
  return { childPersonId: '', subject: '', provided: '' as '' | 'yes' | 'no', providedOn: '' };
}
