import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent } from '@ccwis/design/angular';
import { CcwisApi, type ReportView } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels } from '../../shared/labels';
import { ProfileFormComponent } from '../person/profile-form.component';

export interface NewPersonCriteria {
  readonly givenName: string;
  readonly familyName: string;
  readonly birthDate: string | null;
  readonly sex: string | null;
}

/**
 * CJAMS ADD PERSON INVOLVED (increment 149; video 1 f0012–f0019, video 3 f0017–f0022): ADD NEW on
 * the intake opens the whole person profile with the search criteria carried in, together with
 * Person Role*, Role* and Head of Household. Saving creates the person with the profile (the server
 * checks the age-driven required questions), adds them to the report and, if asked, makes them
 * head of household. A close match asks for the reason a new record is needed (ADR-0008).
 */
@Component({
  selector: 'ccwis-intake-add-person',
  imports: [FormsModule, AlertComponent, ProfileFormComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="ds-card add" aria-labelledby="add-person-h">
      <header><h2 id="add-person-h">Add person involved</h2></header>
      <div class="ds-card-body">
        <fieldset class="plain">
          <legend class="ds-label">Person role <span class="ds-req">(required)</span></legend>
          @for (o of codes.options('person-role'); track o.key) {
            <label class="ds-check"
              ><input type="radio" name="add-person-role" [value]="o.key" [(ngModel)]="personRole" />
              {{ o.label }}</label
            >
          }
        </fieldset>
        <fieldset class="plain">
          <legend class="ds-label">Role <span class="ds-req">(required)</span></legend>
          <div class="roles">
            @for (r of codes.options('participant-role'); track r.key) {
              <label class="ds-check"
                ><input type="checkbox" [name]="'add-role-' + r.key" [(ngModel)]="roles[r.key]" />
                {{ r.label }}</label
              >
            }
          </div>
        </fieldset>
        <label class="ds-check"
          ><input type="checkbox" name="add-hoh" [(ngModel)]="headOfHousehold" /> Head of household</label
        >
        <div aria-live="polite">
          @if (duplicate()) {
            <ds-alert type="warning" heading="This person may already exist"
              >{{ duplicate() }}. Use the existing record, or say why a new one is needed.</ds-alert
            >
            <div class="ds-field">
              <label for="add-reason">Reason for a new record <span class="ds-req">(required)</span></label>
              <input id="add-reason" name="reason" [(ngModel)]="duplicateReason" />
            </div>
          }
        </div>
        <ccwis-profile-form
          mode="add"
          [prefill]="criteria()"
          [busy]="busy()"
          [problem]="problem()"
          submitLabel="Save person"
          (submitted)="save($event)"
          (cancelled)="cancelled.emit()"
        />
      </div>
    </section>
  `,
  styles: `
    .add {
      margin-top: 1rem;
    }
    fieldset.plain {
      border: 0;
      padding: 0;
      margin: 0 0 0.75rem;
    }
    /* Unified pass (U-EXPAND): roles in an even four-column grid on a wide card (one on phones). */
    .roles {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 12.5rem), 1fr));
      gap: var(--space-1) var(--space-4);
    }
  `,
})
export class IntakeAddPersonComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly report = input.required<ReportView>();
  readonly criteria = input.required<NewPersonCriteria>();
  /** The person was saved and added; the page reloads the report and shows the CJAMS note. */
  readonly saved = output<string>();
  readonly cancelled = output<void>();

  protected readonly busy = signal(false);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly duplicate = signal('');
  protected personRole = '';
  protected roles: Record<string, boolean> = {};
  protected headOfHousehold = false;
  protected duplicateReason = '';

  constructor() {
    void this.codes.load('participant-role', 'person-role');
  }

  protected async save(body: Record<string, unknown>): Promise<void> {
    const roles = Object.keys(this.roles).filter((k) => this.roles[k]);
    const missing = !this.personRole
      ? 'Choose the person role: in household or other.'
      : roles.length === 0
        ? 'Choose at least one role for this person.'
        : '';
    if (missing) {
      this.problem.set({ status: 422, message: missing, details: [], reference: '' });
      return;
    }
    this.problem.set(null);
    this.busy.set(true);
    const { givenName, familyName, ...profile } = body;
    try {
      const person = await this.api.createPerson({
        givenName,
        familyName,
        ...(this.duplicateReason.trim() ? { duplicateReason: this.duplicateReason.trim() } : {}),
        profile,
      });
      const reportId = this.report().id;
      await this.api.addParticipant(reportId, { personId: person.id, roles, personRole: this.personRole });
      if (this.headOfHousehold) {
        const r = await this.api.report(reportId);
        const added = r.participants.find((p) => p.personId === person.id);
        if (added) await this.api.setHeadOfHousehold(reportId, added.id, r.version);
      }
      this.saved.emit(`${String(givenName)} ${String(familyName)}`);
    } catch (err) {
      const p = toProblem(err);
      if (p.status === 409 && p.details[0]?.field === 'duplicateReason')
        this.duplicate.set(p.details[0]?.message ?? p.message);
      else this.problem.set(p);
    } finally {
      this.busy.set(false);
    }
  }
}
