import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type OnInit,
  output,
  signal,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { type FieldDefinition, type FormDefinition, type FormResponse, isVisible } from '@ccwis/engine-forms';
import { AlertComponent, BadgeComponent, IconComponent } from '@ccwis/design/angular';
import { CcwisApi, type ReportView } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels, formCodeTables } from '../../shared/labels';
import { applicableAnswers, derivedOn, inferredChoice, type SdmPerson } from './sdm-tool.answers';

/** Sections that are not groups of maltreatment items (increment 144: by key, in the CJAMS order). */
const OVERRIDE_SECTIONS = new Set(['screen-out-override', 'screen-in-override']);
const RESPONSE_TYPE_SECTIONS = new Set(['response-mandatory', 'response-discretionary']);
const OTHER_SECTIONS = new Set([
  'alleged-persons',
  'indicators',
  'override-choice',
  'response-time-decision',
  'dangered-influence',
  'worker',
]);

/**
 * The screening tool (increment 85; CJAMS intake screening tab, prototype `intake-sdm`): the
 * mandatory questions, the maltreatment groups, the screen-in and screen-out overrides and the
 * worker's recommendation. The instrument is the purpose's configured form; the result comes from
 * the server's decision tables.
 *
 * Increment 144 (video fidelity, CJAMS 15m42s–19m58s): the alleged victims (remove, reset) and
 * maltreators (reset) on the tool; every maltreatment group shown, so items are marked without
 * allegation rows; "No overrides apply" by default and the screen-in override greyed once an item is
 * marked; the response time decision; Dangered influence; the derived criteria greyed and ticked.
 */
@Component({
  selector: 'ccwis-sdm-tool',
  imports: [FormsModule, NgTemplateOutlet, AlertComponent, BadgeComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './sdm-tool.component.html',
  styleUrl: './sdm-tool.component.css',
})
export class SdmToolComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly report = input.required<ReportView>();
  readonly readOnly = input(false, { transform: booleanAttribute });
  /**
   * UI refinement 2026-11-17 (the CPS case's Screening tool page): the read-only answers grouped by
   * their section, each group a card, in the same order and words. The intake's own view keeps the list.
   */
  readonly grouped = input(false, { transform: booleanAttribute });
  readonly saved = output<void>();

  protected readonly form = signal<FormDefinition | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  /** The answers being edited; a new object on each change so computed views follow. */
  protected readonly answers = signal<FormResponse>({});

  protected readonly questions = computed(() => this.sections('indicators'));
  protected readonly worker = computed(() => this.sections('worker'));
  protected readonly overrideChoice = computed(() => this.sections('override-choice'));
  protected readonly responseTime = computed(() => this.sections('response-time-decision'));
  protected readonly dangered = computed(() => this.sections('dangered-influence'));
  protected readonly hasPersons = computed(() => this.sections('alleged-persons').length > 0);
  /** Every maltreatment group, in the catalogue order (CJAMS lists them all). */
  protected readonly groups = computed(() =>
    (this.form()?.sections ?? []).filter(
      (s) =>
        !OTHER_SECTIONS.has(s.key) && !OVERRIDE_SECTIONS.has(s.key) && !RESPONSE_TYPE_SECTIONS.has(s.key),
    ),
  );
  /** Increment 86: the overrides and the CPS response type criteria (CJAMS sections 2 and 3). */
  protected readonly overrides = computed(() =>
    (this.form()?.sections ?? []).filter((s) => OVERRIDE_SECTIONS.has(s.key)),
  );
  protected readonly responseType = computed(() =>
    (this.form()?.sections ?? []).filter((s) => RESPONSE_TYPE_SECTIONS.has(s.key)),
  );
  /** The groups the allegations point to (a badge; increment 144 shows every group). */
  protected readonly fromAllegations = computed(() => new Set(this.report().sdm?.openGroups ?? []));
  /** Increment 144: the people on the report with each role (CJAMS pre-fills the lists from them). */
  private readonly people = computed(() => {
    const named = (role: string): SdmPerson[] =>
      this.report()
        .participants.filter((p) => p.roles.includes(role))
        .map((p) => ({
          id: p.id,
          name: p.person ? `${p.person.givenName} ${p.person.familyName}` : 'Unnamed person',
        }));
    return { victims: named('alleged-victim'), maltreators: named('alleged-maltreator') };
  });
  protected readonly victims = computed(() => this.listed('allegedVictims', this.people().victims));
  protected readonly maltreators = computed(() =>
    this.listed('allegedMaltreators', this.people().maltreators),
  );
  /** Increment 144: the greyed criteria and the ones the answers tick (cps-ir.sdm-derived, from the server). */
  private readonly derivedKeys = computed(
    () => new Set(Object.values(this.report().sdm?.derived ?? {}).flat()),
  );
  private readonly derivedTicked = computed(() =>
    derivedOn({ ...this.answers(), ...(this.report().sdm?.facts ?? {}) }, this.report().sdm?.derived ?? {}),
  );
  protected readonly markedCount = computed(
    () =>
      this.groups()
        .flatMap((g) => g.fields)
        .filter((f) => f.type === 'checkbox' && this.answers()[f.key] === true).length,
  );
  protected readonly unanswered = computed(
    () =>
      this.questions()
        .flatMap((s) => s.fields)
        .filter((f) => f.required && this.visible(f) && !this.answers()[f.key]).length,
  );
  /** Read-only: every answered question and marked item, with its section. */
  /** The read-only answers in runs of the same section, in form order (for `grouped`). */
  protected readonly summaryGroups = computed(() => {
    const groups: { section: string; items: { section: string; label: string; value: string }[] }[] = [];
    for (const s of this.summary()) {
      const last = groups.at(-1);
      if (last && last.section === s.section) last.items.push(s);
      else groups.push({ section: s.section, items: [s] });
    }
    return groups;
  });
  protected readonly summary = computed(() =>
    (this.form()?.sections ?? []).flatMap((s) =>
      s.fields
        .filter((f) => this.visible(f))
        .map((f) => ({ section: s.label, label: f.label, value: this.display(f) }))
        .filter((x) => x.value !== ''),
    ),
  );

  ngOnInit(): void {
    const sdm = this.report().sdm;
    if (!sdm) return;
    // Increment 86: a new tool starts with the allegations' sub-types marked.
    const fromAllegations = Object.fromEntries(
      this.report()
        .allegations.map((a) => a.subtype)
        .filter((k): k is string => Boolean(k))
        .map((k) => [k, true]),
    );
    const saved = sdm.answers ?? fromAllegations;
    this.answers.set({
      // Increment 144: the lists start with everyone in the role; the override starts at none (an
      // answer saved before the choice existed shows the override its reasons belong to).
      allegedVictims: this.people().victims.map((p) => p.id),
      allegedMaltreators: this.people().maltreators.map((p) => p.id),
      overrideChoice: inferredChoice(saved),
      // The video's first view of Dangered influence shows "No" chosen (PO question: a default or a choice?).
      infantCorporalPunishment: 'no',
      ...saved,
    });
    void this.api.form(sdm.formKey).then(
      async (f) => {
        await this.codes.load(...formCodeTables(f.definition));
        this.form.set(f.definition);
      },
      (err: unknown) => this.problem.set(toProblem(err)),
    );
  }

  private sections(key: string) {
    return (this.form()?.sections ?? []).filter((s) => s.key === key);
  }

  /** The people on a list, in the order of the report's participants. */
  private listed(key: string, everyone: readonly SdmPerson[]): SdmPerson[] {
    const ids = this.answers()[key];
    return Array.isArray(ids) ? everyone.filter((p) => ids.includes(p.id)) : [...everyone];
  }

  /** CJAMS: the remove button next to an alleged victim. */
  protected removeVictim(id: string): void {
    this.set(
      'allegedVictims',
      this.victims()
        .filter((p) => p.id !== id)
        .map((p) => p.id),
    );
  }

  /** CJAMS "Reset alleged victim(s)" / "Reset alleged maltreator(s)": back to everyone in the role. */
  protected reset(key: 'allegedVictims' | 'allegedMaltreators'): void {
    const all = key === 'allegedVictims' ? this.people().victims : this.people().maltreators;
    this.set(
      key,
      all.map((p) => p.id),
    );
  }

  protected isDerived(key: string): boolean {
    return this.derivedKeys().has(key);
  }

  /** CJAMS greys the screen-in override once a maltreatment item is marked. */
  protected optionDisabled(field: string, option: string): boolean {
    return field === 'overrideChoice' && option === 'screen-in' && this.markedCount() > 0;
  }

  /** CPS-015: the screen-in override is greyed; say why under the choice. */
  protected screenInHint(field: string): boolean {
    return field === 'overrideChoice' && this.markedCount() > 0;
  }

  /** The answers that apply: a follow-up of a hidden question is hidden too (e.g. an override's "Other"). */
  private readonly applying = computed(() =>
    applicableAnswers(
      (this.form()?.sections ?? []).flatMap((s) => s.fields),
      this.answers(),
      () => false,
    ),
  );

  protected visible(f: FieldDefinition): boolean {
    return isVisible(f, this.applying());
  }

  protected anyVisible(fields: readonly FieldDefinition[]): boolean {
    return fields.some((f) => this.visible(f));
  }

  protected value(key: string): string {
    const v = this.answers()[key];
    return v === null || v === undefined ? '' : String(v);
  }

  protected checked(key: string): boolean {
    return this.isDerived(key) ? this.derivedTicked().has(key) : this.answers()[key] === true;
  }

  protected set(key: string, value: string | boolean | string[]): void {
    this.answers.update((a) => ({ ...a, [key]: value === '' ? null : value }));
    // Marking an item takes the (now greyed) screen-in override back to "No overrides apply".
    if (this.answers()['overrideChoice'] === 'screen-in' && this.markedCount() > 0)
      this.answers.update((a) => ({ ...a, overrideChoice: 'none' }));
  }

  protected count(fields: readonly FieldDefinition[]): number {
    return fields.reduce((n, f) => {
      if (!this.visible(f)) return n;
      if (f.type === 'checkbox') return n + (this.checked(f.key) ? 1 : 0);
      const v = this.answers()[f.key];
      return n + (f.type === 'multiselect' && Array.isArray(v) ? v.length : 0);
    }, 0);
  }

  /** Increment 97: reason lists (multiselect). */
  protected has(key: string, option: string): boolean {
    const v = this.answers()[key];
    return Array.isArray(v) && v.includes(option);
  }

  protected toggle(key: string, option: string, on: boolean): void {
    this.answers.update((a) => {
      const now = Array.isArray(a[key]) ? (a[key] as string[]) : [];
      const next = on ? [...new Set([...now, option])] : now.filter((x) => x !== option);
      return { ...a, [key]: next.length ? next : null };
    });
  }

  protected options(f: FieldDefinition) {
    return f.codeTable ? this.codes.options(f.codeTable) : [];
  }

  protected errorFor(key: string): string | null {
    return this.problem()?.details?.find((d) => d.field === key)?.message ?? null;
  }

  protected async save(): Promise<void> {
    this.busy.set(true);
    this.problem.set(null);
    try {
      // Only what applies is sent: hidden follow-up answers do not linger; the server derives the
      // greyed criteria itself.
      const fields = (this.form()?.sections ?? []).flatMap((s) => s.fields);
      const answers = applicableAnswers(fields, this.answers(), (k) => this.isDerived(k));
      await this.api.saveReportSdm(this.report().id, answers, this.report().version);
      this.saved.emit();
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }

  private display(f: FieldDefinition): string {
    const v = this.answers()[f.key];
    if (v === null || v === undefined || v === false || v === '') return '';
    if (v === true) return 'Marked';
    if (Array.isArray(v)) {
      if (f.key === 'allegedVictims' || f.key === 'allegedMaltreators')
        return (f.key === 'allegedVictims' ? this.victims() : this.maltreators())
          .map((p) => p.name)
          .join(', ');
      return v.map((x) => (f.codeTable ? this.codes.label(f.codeTable, String(x)) : String(x))).join(', ');
    }
    return f.codeTable ? this.codes.label(f.codeTable, String(v)) : String(v);
  }
}
