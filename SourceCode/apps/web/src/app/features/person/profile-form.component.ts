import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  type OnInit,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent, IconComponent, shortDate } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import type { ApiProblem } from '../../core/api/api';
import type { FieldRule, PersonProfile, ProfileRules } from '../../core/api/person-types';
import { CodeLabels } from '../../shared/labels';
import {
  ageDetail,
  ageGroupOf,
  bodyOf,
  draftOf,
  EARLIER_PHYSICAL,
  PHYSICAL_SELECTS,
  PROFILE_FORM_TABLES,
  type ProfileDraft,
  SAFETY_QUESTIONS,
} from './profile-draft';

const OPEN: FieldRule = { required: false, enabled: true, shown: true };
/** Questions AFCARS or NCANDS report: CJAMS highlights them in yellow (video 1 f0012). */
const FEDERAL = new Set([
  'birthDate',
  'sex',
  'races',
  'ethnicity',
  'priorAdoption',
  'priorAdoptionIntercountry',
  'priorGuardianship',
  'icwaInquiry',
  'icwaUnderDefinition',
  'motherMarried',
  'maritalStatus',
]);
const REQUIRED_LABELS: [field: string, label: string][] = [
  ['sex', 'Gender'],
  ['races', 'Race'],
  ['ethnicity', 'Ethnicity'],
  ['birthDate', 'Date of birth'],
  ['priorAdoption', 'Has the child ever been legally adopted?'],
  ['priorGuardianship', 'Prior legal guardianship'],
  ['icwaInquiry', 'ICWA Status Inquiry'],
  ['icwaUnderDefinition', 'Is child ICWA under definition'],
  ['maritalStatus', 'Marital status'],
];

/** Increment 179: the ICWA follow-up questions (CJAMS Person Module r43–r47). */
const FOLLOW_UP_LABELS: [field: string, label: string][] = [
  ['icwaMembership', 'Current member or eligible for membership?'],
  ['icwaTribeName', 'Name of the federally recognized tribe'],
  ['icwaLegalNotice', 'Was legal notice sent to the tribe?'],
  ['icwaNotifiedOn', 'Date of notification'],
];

/**
 * The CJAMS person profile form (increment 149; video 1 f0012–f0019, f0087–f0088; video 3
 * f0017–f0037), used to add a person at intake (`add`) and to change a profile (`update`). Which
 * questions are required, disabled or hidden comes from `person.profile-rules` for the age the date
 * of birth gives; the server checks the same rules. Federally reported questions are highlighted.
 */
@Component({
  selector: 'ccwis-profile-form',
  imports: [FormsModule, AlertComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './profile-form.component.html',
  styleUrl: './profile-form.component.css',
})
export class ProfileFormComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly person = input<PersonProfile | null>(null);
  readonly prefill = input<{
    givenName: string;
    familyName: string;
    birthDate?: string | null;
    sex?: string | null;
  } | null>(null);
  readonly mode = input<'add' | 'update'>('update');
  readonly busy = input(false);
  readonly problem = input<ApiProblem | null>(null);
  readonly submitLabel = input('Save');
  /** CW-ASMT-001: the form's id, so a Save outside it (the section header) submits it. */
  readonly formId = input<string | null>(null);
  readonly submitted = output<Record<string, unknown>>();
  readonly cancelled = output<void>();

  protected readonly rules = signal<ProfileRules | null>(null);
  protected readonly missing = signal<string[]>([]);
  protected readonly safetyQuestions = SAFETY_QUESTIONS;
  protected readonly physicalSelects = PHYSICAL_SELECTS;
  protected readonly date = shortDate;
  protected d: ProfileDraft = draftOf(null, null);

  async ngOnInit(): Promise<void> {
    this.d = draftOf(this.person(), this.prefill());
    await Promise.all([
      this.api.profileRules().then((r) => this.rules.set(r)),
      this.codes.load(...PROFILE_FORM_TABLES),
      this.codes.loadRetired('sex', 'ethnicity', 'race'),
    ]);
  }

  /** The rule for a question at the age the entered date of birth gives. */
  protected rule(field: string): FieldRule {
    const r = this.rules();
    if (!r) return OPEN;
    const group = ageGroupOf(String(this.d.values['birthDate'] ?? ''), r, new Date(Date.now()));
    return r.rules[this.mode()][group][field] ?? OPEN;
  }
  /** Increment 179: a follow-up question is shown, and then required, when its parent has the answer. */
  protected follow(field: string): { shown: boolean; required: boolean } {
    const f = this.rules()?.followUps?.[field];
    if (!f) return { shown: false, required: false };
    const shown =
      this.d.values[f.parent] === f.parentValue &&
      (!this.rules()?.followUps?.[f.parent] || this.follow(f.parent).shown);
    return { shown, required: shown && f.required };
  }

  /**
   * Increment 173 (CJAMS SEN document): the "Substance exposed newborn" box can be ticked only for a
   * child younger than the agency's limit (65 days); a ticked box can always be unticked.
   */
  protected senEnabled(): boolean {
    if (this.d.values['substanceExposedNewborn'] === true) return true;
    const limit = this.rules()?.thresholds.senEligibleUnderDays;
    const dob = String(this.d.values['birthDate'] ?? '');
    if (!this.rule('substanceExposedNewborn').enabled || !dob) return false;
    if (limit === undefined) return true;
    return (Date.now() - Date.parse(`${dob}T00:00:00`)) / 86_400_000 < limit;
  }
  protected req(field: string): boolean {
    return this.rule(field).required;
  }
  protected federal(field: string): boolean {
    return FEDERAL.has(field);
  }

  protected age(): string {
    const dob = String(this.d.values['birthDate'] ?? '');
    return dob ? ageDetail(dob, new Date(Date.now())) : '';
  }

  /** A stored value the list no longer offers stays selectable until changed. */
  protected options(table: string, field: string): { key: string; label: string }[] {
    const opts = this.codes.options(table);
    const v = String(this.d.values[field] ?? '');
    return v && !opts.some((o) => o.key === v)
      ? [...opts, { key: v, label: this.codes.label(table, v) }]
      : opts;
  }

  /** CJAMS: "Is a US citizen?" Yes sets Primary Citizenship Of to the United States and locks it. */
  protected citizen(answer: string): void {
    this.d.values['usCitizen'] = answer;
    if (answer === 'yes') this.d.values['citizenship'] = 'usa';
  }

  protected earlierPhysical(): string {
    const ph = (this.person()?.physical ?? {}) as Record<string, unknown>;
    return EARLIER_PHYSICAL.filter(([k]) => ph[k])
      .map(([k, label]) => `${label}: ${String(ph[k])}`)
      .join(' · ');
  }

  protected submit(): void {
    const v = this.d.values;
    const missing: string[] = [];
    if (!String(v['givenName']).trim()) missing.push('First name');
    if (!String(v['familyName']).trim()) missing.push('Last name');
    for (const [field, label] of REQUIRED_LABELS) {
      if (!this.req(field)) continue;
      const empty = field === 'races' ? !Object.values(this.d.races).some(Boolean) : !v[field];
      if (empty) missing.push(label);
    }
    for (const [field, label] of FOLLOW_UP_LABELS)
      if (this.follow(field).required && !v[field]) missing.push(label);
    if (this.req('workerSafety'))
      for (const [q, label] of SAFETY_QUESTIONS) if (!this.d.safety[q]?.answer) missing.push(label);
    this.missing.set(missing);
    if (missing.length) return;
    this.submitted.emit(bodyOf(this.d));
  }
}
