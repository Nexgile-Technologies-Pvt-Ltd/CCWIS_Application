import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BadgeComponent, IconComponent } from '@ccwis/design/angular';
import { CcwisApi, type PersonSummary, type ReportView } from '../../core/api/ccwis-api';
import { toProblem } from '../../core/api/api';
import { ageText, ageYears, CodeLabels } from '../../shared/labels';
import { PersonFinderComponent } from '../../shared/person-finder.component';

/**
 * CJAMS "Quick Person Details" (increment 98): while taking the call the screener notes who is
 * involved (name, date of birth or age, gender, role); on "Who is involved" each card is searched in
 * the person index and, once found or created, joins the report with the card's roles.
 */
@Component({
  selector: 'ccwis-quick-persons',
  imports: [FormsModule, BadgeComponent, IconComponent, PersonFinderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="block ds-form-section" aria-labelledby="qp-h">
      <h3 class="h3 ds-form-section-title" id="qp-h">
        <span class="ds-section-icon" aria-hidden="true"><ds-icon name="people" [size]="18" /></span>
        Quick person details
      </h3>
      <p class="ds-hint">Note who the caller mentions; search for each of them on "Who is involved".</p>
      @if (problem(); as e) {
        <p class="ds-error" role="alert">{{ e }}</p>
      }
      <ul class="cards">
        @for (q of open(); track q.id) {
          <li>
            <strong>{{ q.givenName }} {{ q.familyName }}</strong>
            <span class="ds-muted">
              {{
                q.birthDate
                  ? 'born ' + q.birthDate + ' (' + ageOf(q.birthDate) + ')'
                  : q.age !== null
                    ? 'about ' + q.age + ' years'
                    : ''
              }}
              {{ q.sex ? ' · ' + codes.label('sex', q.sex) : '' }}</span
            >
            @for (r of q.roles; track r) {
              <ds-badge tone="neutral">{{ codes.label('participant-role', r) }}</ds-badge>
            }
            @if (mode() === 'resolve') {
              <button type="button" class="ds-btn small" (click)="finding.set(q.id)">
                Find<span class="sr-only"> {{ q.givenName }} {{ q.familyName }}</span>
              </button>
            }
            <button type="button" class="ds-btn small danger" [disabled]="busy()" (click)="remove(q.id)">
              Remove<span class="sr-only"> {{ q.givenName }} {{ q.familyName }}</span>
            </button>
            @if (finding() === q.id) {
              <ccwis-person-finder
                [prefill]="{ givenName: q.givenName, familyName: q.familyName, birthDate: q.birthDate }"
                (chosen)="resolve(q.id, $event)"
              />
            }
          </li>
        } @empty {
          <li class="ds-muted ds-empty-inline">No quick person cards.</li>
        }
      </ul>
      @if (mode() === 'note') {
        <div class="row ds-field-grid">
          <div class="ds-field">
            <label for="qp-given">First name on the card <span class="ds-req">(required)</span></label>
            <input id="qp-given" name="qpGiven" [(ngModel)]="draft.givenName" />
          </div>
          <div class="ds-field">
            <label for="qp-family">Last name on the card <span class="ds-req">(required)</span></label>
            <input id="qp-family" name="qpFamily" [(ngModel)]="draft.familyName" />
          </div>
          <div class="ds-field">
            <label for="qp-dob">Birth date on the card</label>
            <input
              id="qp-dob"
              name="qpDob"
              type="date"
              [ngModel]="draft.birthDate"
              (ngModelChange)="birthDateChanged($event)"
            />
          </div>
          <div class="ds-field">
            <label for="qp-age">Age on the card</label>
            <input
              id="qp-age"
              name="qpAge"
              type="number"
              min="0"
              max="120"
              [(ngModel)]="draft.age"
              [attr.aria-describedby]="draft.birthDate ? 'qp-age-hint' : null"
            />
            @if (draft.birthDate) {
              <p class="ds-hint" id="qp-age-hint">Worked out from the birth date.</p>
            }
          </div>
          <div class="ds-field">
            <label for="qp-sex">Gender on the card</label>
            <select id="qp-sex" name="qpSex" [(ngModel)]="draft.sex">
              <option value="">Not known</option>
              @for (o of codes.options('sex'); track o.key) {
                <option [value]="o.key">{{ o.label }}</option>
              }
            </select>
          </div>
        </div>
        <!-- CPS-005: a person can hold several roles on the report (one or more). -->
        <fieldset class="ds-field qp-roles">
          <legend class="ds-label">
            Role in the report <span class="ds-req">(required: choose one or more)</span>
          </legend>
          <div class="qp-roles-grid">
            @for (o of codes.options('participant-role'); track o.key) {
              <label class="ds-check"
                ><input type="checkbox" [name]="'qp-role-' + o.key" [(ngModel)]="draft.roles[o.key]" />
                {{ o.label }}</label
              >
            }
          </div>
        </fieldset>
        <button
          type="button"
          class="ds-btn"
          [disabled]="busy() || !draft.givenName.trim() || !draft.familyName.trim() || !draftRoles().length"
          (click)="add()"
        >
          <ds-icon name="add" [size]="18" /> Add quick person card
        </button>
      }
    </section>
  `,
  styles: `
    /* Unified pass (U-INTAKE): an ordinary form section (heading and hairline, no box), a compact
       empty note and the six card fields in one aligned grid. */
    .row {
      --field-min: 10rem;
      margin-top: var(--space-3);
    }
    .row + .ds-btn,
    .qp-roles + .ds-btn {
      margin-top: var(--space-3);
    }
    .qp-roles {
      margin: var(--space-3) 0 0;
      border: 0;
      padding: 0;
      min-width: 0;
    }
    .qp-roles-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 13rem), 1fr));
      gap: var(--space-1) var(--space-4);
    }
    .cards {
      list-style: none;
      padding: 0;
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
    }
    .cards li {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
      align-items: center;
      border: 1px solid var(--line);
      border-radius: var(--radius-md);
      padding: var(--space-2) var(--space-3);
    }
    .cards li.ds-empty-inline {
      border: 0;
      padding: var(--space-2) var(--space-3);
    }
  `,
})
export class QuickPersonsComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly report = input.required<ReportView>();
  /** note: add cards (taking the call); resolve: find each card in the person index. */
  readonly mode = input<'note' | 'resolve'>('note');
  readonly changed = output<string>();

  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  protected readonly finding = signal<string | null>(null);
  protected readonly open = computed(() =>
    (this.report().quickPersons ?? []).filter((q) => !q.resolvedPersonId),
  );
  protected draft = this.blank();
  protected readonly ageOf = ageText;

  constructor() {
    void this.codes.load('sex', 'participant-role');
  }

  /** CPS-005: the roles ticked on the card. */
  protected draftRoles(): string[] {
    return Object.keys(this.draft.roles).filter((k) => this.draft.roles[k]);
  }

  /** CPS-002: a birth date on the card fills in the age on the card (the worker can still change it). */
  protected birthDateChanged(value: string): void {
    this.draft.birthDate = value;
    const age = ageYears(value || null);
    if (age !== null && age >= 0 && age <= 120) this.draft.age = age;
  }

  protected add(): Promise<void> {
    const d = this.draft;
    return this.run(
      () =>
        this.api.intakePost(`reports/${this.report().id}/quick-persons`, {
          givenName: d.givenName.trim(),
          familyName: d.familyName.trim(),
          ...(d.birthDate ? { birthDate: d.birthDate } : {}),
          ...(d.age !== '' && d.age !== null ? { age: Number(d.age) } : {}),
          ...(d.sex ? { sex: d.sex } : {}),
          roles: this.draftRoles(),
        }),
      'Quick person card added.',
      () => (this.draft = this.blank()),
    );
  }

  protected resolve(quickId: string, p: PersonSummary): Promise<void> {
    return this.run(
      () =>
        this.api.intakePost(`reports/${this.report().id}/quick-persons/${quickId}/resolve`, {
          personId: p.id,
        }),
      `${p.givenName} ${p.familyName} added to the report.`,
      () => this.finding.set(null),
    );
  }

  protected remove(quickId: string): Promise<void> {
    return this.run(
      () => this.api.intakePost(`reports/${this.report().id}/quick-persons/${quickId}/remove`, {}),
      'Quick person card removed.',
    );
  }

  private async run(work: () => Promise<unknown>, message: string, after?: () => void): Promise<void> {
    this.busy.set(true);
    this.problem.set('');
    try {
      await work();
      after?.();
      this.changed.emit(message);
    } catch (err) {
      const p = toProblem(err);
      this.problem.set([p.message, ...p.details.map((x) => x.message)].join(' '));
    } finally {
      this.busy.set(false);
    }
  }

  private blank() {
    return {
      givenName: '',
      familyName: '',
      birthDate: '',
      age: '' as string | number | null,
      sex: '',
      roles: {} as Record<string, boolean>,
    };
  }
}
