import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  type ElementRef,
  inject,
  input,
  type OnInit,
  output,
  signal,
  viewChild,
} from '@angular/core';
import {
  type FieldDefinition,
  type FormDefinition,
  type FormResponse,
  validateResponse,
} from '@ccwis/engine-forms';
import {
  ActionBarComponent,
  AlertComponent,
  EmptyStateComponent,
  IconComponent,
  isIconName,
  SectionMenuComponent,
  type SectionMenuItem,
  shortDate,
} from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiErrorDetail as ErrorDetail, toProblem } from '../../core/api/api';
import type { ServiceCaseView } from '../../core/api/casework-types';
import type { CaseRecord } from '../../core/api/cps-types';
import type { PersonProfile } from '../../core/api/person-types';
import { CodeLabels, personName } from '../../shared/labels';

const FORM = 'casework.social-history';
const CHILD = 'child';
/** The host context lists the Details grids name in `prefillRows` (form `casework.social-history` v2). */
const ROWS_ALL = 'child.education';
const ROWS_AT_PLACEMENT = 'child.education.at-placement';

type Member = ServiceCaseView['members'][number];
type Education = Readonly<Record<string, unknown>>;
type Answers = Record<string, string>;

/**
 * Increment 183 (ROH-25; CJAMS Social History tab): the case's social history, a configured form
 * (`casework.social-history`) filed as a case record of kind `social-history`.
 *
 * Increment 247 (OOH-37; part B, B11): one social history per child. The worker picks the child;
 * that child's latest version is the current record, shown and edited under the form's
 * sub-sections (the sections with an icon: Necessitate Placement, Family History, Description of
 * Child on entry, Details) in a vertical section menu. SAVE files a new version (no approval);
 * CANCEL puts back the current record. "+ HISTORY" opens Select Record, which lists the child's
 * versions and opens an earlier one read-only. Details shows the form's three school grids, filled
 * from the child's Education records (each column's `prefill` names the attribute). Records saved
 * before increment 247 have no child: they are listed in every child's Select Record as "Whole case".
 */
@Component({
  selector: 'ccwis-social-history-section',
  imports: [ActionBarComponent, AlertComponent, EmptyStateComponent, IconComponent, SectionMenuComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './social-history-section.component.html',
  styleUrl: './social-history-section.component.css',
})
export class SocialHistorySectionComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly codes = inject(CodeLabels);
  private readonly document = inject(DOCUMENT);
  /** The case path under the API (casework/cases/<id>). */
  readonly basePath = input.required<string>();
  readonly records = input<CaseRecord[]>([]);
  readonly editable = input(false);
  readonly changed = output<string>();

  private readonly selectDialog = viewChild<ElementRef<HTMLDialogElement>>('select');
  private readonly summaryBox = viewChild<ElementRef<HTMLElement>>('summaryBox');

  protected readonly form = signal<FormDefinition | null>(null);
  protected readonly view = signal<ServiceCaseView | null>(null);
  protected readonly problem = signal('');
  protected readonly childId = signal('');
  protected readonly tab = signal('');
  /** An earlier version opened from Select Record (read-only). */
  protected readonly viewing = signal<CaseRecord | null>(null);
  protected readonly draft = signal<Answers>({});
  protected readonly dirty = signal(false);
  protected readonly errors = signal<ErrorDetail[]>([]);
  protected readonly busy = signal(false);
  /** The chosen child's Education records; null until loaded, `restricted` without access. */
  protected readonly education = signal<{ restricted: boolean; items: Education[]; failed?: boolean } | null>(
    null,
  );
  protected readonly date = shortDate;

  protected readonly children = computed<Member[]>(
    () => this.view()?.members.filter((m) => m.roles.includes('child')) ?? [],
  );
  protected readonly childName = computed(() =>
    personName(this.children().find((m) => m.personId === this.childId())?.person),
  );
  /** The sub-sections: the form's sections with an icon. */
  protected readonly subSections = computed(() => (this.form()?.sections ?? []).filter((s) => s.icon));
  protected readonly current = computed(
    () => this.subSections().find((s) => s.key === this.tab()) ?? this.subSections()[0] ?? null,
  );
  private readonly narratives = computed<FieldDefinition[]>(() =>
    this.subSections()
      .flatMap((s) => s.fields)
      .filter((f) => f.type !== 'grid' && f.type !== 'guidance'),
  );
  private readonly all = computed(() => this.records().filter((r) => r.formKey === FORM));
  /** The chosen child's versions, newest first (records without a child count for every child). */
  protected readonly versions = computed(() =>
    this.all()
      .filter((r) => this.isLegacy(r) || r.answers[CHILD] === this.childId())
      .slice()
      .reverse(),
  );
  /** The current record: the child's own latest version. */
  protected readonly latest = computed(
    () => this.versions().find((r) => r.answers[CHILD] === this.childId()) ?? null,
  );
  protected readonly canEdit = computed(() => this.editable() && !this.viewing());
  /** What the read-only view shows: the version opened, else the current record. */
  protected readonly shown = computed<Answers>(() => text((this.viewing() ?? this.latest())?.answers ?? {}));
  protected readonly summary = computed(() => {
    const l = this.latest();
    const n = this.versions().length;
    if (!l)
      return n
        ? `No social history for this child yet; ${n} whole-case version${n > 1 ? 's' : ''} recorded earlier.`
        : 'No social history recorded for this child.';
    return `Current record recorded ${this.date(l.completedAt)}; ${n} version${n > 1 ? 's' : ''} in all.`;
  });
  protected readonly status = computed(() =>
    this.busy() ? 'Saving…' : this.dirty() ? 'Changes not saved' : this.latest() ? 'All changes saved' : '',
  );
  protected readonly menu = computed<SectionMenuItem[]>(() =>
    this.subSections().map((s) => {
      const fields = s.fields.filter((f) => f.type !== 'grid' && f.type !== 'guidance');
      const values = this.canEdit() ? this.draft() : this.shown();
      const filled = fields.length > 0 && fields.every((f) => !!values[f.key]?.trim());
      const missing = this.canEdit() && fields.some((f) => f.required && !values[f.key]?.trim());
      return {
        id: s.key,
        label: s.label,
        icon: isIconName(s.icon ?? '') ? (s.icon as SectionMenuItem['icon']) : 'list',
        ...(fields.length ? { marks: { done: filled, missing: !filled && missing } } : {}),
      };
    }),
  );

  async ngOnInit(): Promise<void> {
    try {
      const [form, view] = await Promise.all([
        this.api.form(FORM),
        this.api.getPath<ServiceCaseView>(this.basePath()),
      ]);
      this.form.set(form.definition);
      this.view.set(view);
      this.tab.set(this.subSections()[0]?.key ?? '');
      const tables = this.subSections()
        .flatMap((s) => s.fields)
        .flatMap((f) => f.columns ?? [])
        .map((c) => c.codeTable)
        .filter((t): t is string => !!t);
      await this.codes.load(...new Set([...tables, 'us-state']));
      const first = this.children()[0];
      if (first) await this.pickChild(first.personId);
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }

  protected name(m: Member): string {
    return personName(m.person);
  }

  protected versionLabel(v: CaseRecord): string {
    const i = this.versions().findIndex((r) => r.id === v.id);
    const who = this.isLegacy(v) ? ', recorded for the whole case' : '';
    return `Version ${this.versions().length - i} of ${this.versions().length}, recorded ${this.date(v.completedAt)}${who}`;
  }

  protected isLegacy(r: CaseRecord): boolean {
    return !r.answers[CHILD];
  }

  protected async pickChild(id: string): Promise<void> {
    this.childId.set(id);
    this.viewing.set(null);
    this.reset();
    this.education.set(null);
    try {
      const p = await this.api.personProfile(id);
      const s = (p as PersonProfile).sections?.['education'];
      this.education.set({ restricted: !!s?.restricted, items: (s?.items ?? []) as Education[] });
    } catch {
      this.education.set({ restricted: false, items: [], failed: true });
    }
  }

  protected edit(key: string, value: string): void {
    this.draft.update((d) => ({ ...d, [key]: value }));
    this.dirty.set(true);
    if (this.errors().length) this.errors.update((es) => es.filter((e) => e.field !== key));
  }

  protected errorOf(key: string): string {
    return this.errors().find((e) => e.field === key)?.message ?? '';
  }

  /** CANCEL: back to the current record, nothing saved. */
  protected cancel(): void {
    this.reset();
  }

  private reset(): void {
    const l = this.latest();
    this.draft.set(
      Object.fromEntries(this.narratives().map((f) => [f.key, text(l?.answers ?? {})[f.key] ?? ''])),
    );
    this.dirty.set(false);
    this.errors.set([]);
  }

  /** SAVE: a new version of the child's social history (no approval step). */
  protected async save(): Promise<void> {
    const f = this.form();
    if (!f) return;
    const answers: Answers = { [CHILD]: this.childId() };
    for (const n of this.narratives()) {
      const v = (this.draft()[n.key] ?? '').trim();
      if (v) answers[n.key] = v;
    }
    const childIds = this.children().map((m) => m.personId);
    const problems = validateResponse(f, answers, (t) => (t === 'case-persons' ? childIds : []));
    if (problems.length) return this.show(problems);
    this.busy.set(true);
    this.problem.set('');
    try {
      await this.api.postPath(`${this.basePath()}/records/social-history`, { answers });
      this.dirty.set(false);
      this.errors.set([]);
      this.changed.emit(`Social history of ${this.childName()} saved.`);
    } catch (err) {
      const p = toProblem(err);
      if (p.details.length) this.show(p.details);
      else this.problem.set(p.message);
    } finally {
      this.busy.set(false);
    }
  }

  private show(problems: readonly ErrorDetail[]): void {
    this.errors.set([...problems]);
    const first = problems.find((p) => this.sectionOf(p.field ?? ''));
    if (first) this.tab.set(this.sectionOf(first.field ?? '') ?? this.tab());
    setTimeout(() => this.summaryBox()?.nativeElement.focus());
  }

  private sectionOf(field: string): string | undefined {
    return this.subSections().find((s) => s.fields.some((f) => f.key === field))?.key;
  }

  /** An error summary link: shows the field's sub-section and moves focus to the field. */
  protected goTo(event: Event, field: string): void {
    event.preventDefault();
    const s = this.sectionOf(field);
    if (s) this.tab.set(s);
    setTimeout(() => this.document.getElementById(`sh-${field}`)?.focus());
  }

  protected openSelect(): void {
    this.selectDialog()?.nativeElement.showModal();
  }

  protected closeSelect(): void {
    this.selectDialog()?.nativeElement.close();
  }

  /** Select Record: the current record goes back to editing; an earlier one opens read-only. */
  protected open(v: CaseRecord): void {
    this.viewing.set(v.id === this.latest()?.id ? null : v);
    this.closeSelect();
  }

  /** A Details grid's rows: the child's Education records (`prefillRows`), newest entry first. */
  protected rowsFor(grid: FieldDefinition): Education[] {
    const e = this.education();
    if (!e || e.restricted) return [];
    const items = [...e.items].sort((a, b) => str(b['enrolledOn']).localeCompare(str(a['enrolledOn'])));
    if (grid.prefillRows === ROWS_ALL) return items;
    if (grid.prefillRows === ROWS_AT_PLACEMENT) {
      const on = this.placementOn();
      if (!on) return [];
      return items.filter((i) => {
        const from = str(i['fromOn']) || str(i['enrolledOn']);
        const to = str(i['toOn']);
        return !!from && from <= on && (!to || to >= on);
      });
    }
    return [];
  }

  protected emptyText(grid: FieldDefinition): string {
    const e = this.education();
    if (!e) return 'Loading the education records…';
    if (e.failed) return 'The education records could not be loaded.';
    if (e.restricted) return 'You do not have access to education records.';
    if (grid.prefillRows === ROWS_AT_PLACEMENT && !this.placementOn())
      return 'No removal is recorded for this child.';
    return 'No education record covers this.';
  }

  /** The child's latest removal date: the time of placement. */
  private placementOn(): string {
    const dates = (this.view()?.removals ?? [])
      .filter((r) => r.childPersonId === this.childId())
      .map((r) => r.removedAt.slice(0, 10))
      .sort();
    return dates.at(-1) ?? '';
  }

  protected cell(row: Education, column: FieldDefinition): string {
    const attr = column.prefill ?? column.key;
    if (attr === 'address') {
      const state = str(row['state']);
      const parts = [
        str(row['addressLine1']),
        str(row['addressLine2']),
        str(row['city']),
        state ? this.codes.label('us-state', state) : '',
        str(row['postalCode']),
      ].filter(Boolean);
      return parts.length ? parts.join(', ') : '—';
    }
    const v = str(row[attr]);
    if (!v) return '—';
    if (column.type === 'date') return this.date(v);
    if (column.codeTable) return this.codes.label(column.codeTable, v);
    return v;
  }
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';
}

function text(answers: FormResponse): Answers {
  return Object.fromEntries(Object.entries(answers).map(([k, v]) => [k, str(v)]));
}
