import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  Injector,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import type { ErrorDetail } from '@ccwis/contracts';
import {
  type ChecklistDocument,
  definitionProblems,
  type FieldDefinition,
  type FieldValue,
  type FormDefinition,
  formFields,
  formProgress,
  type FormResponse,
  type GridRow,
  gridRows,
  isRequired,
  isVisible,
  liveDecision,
  manualChoice,
  normaliseResponse,
  optionTable,
  scoreForm,
  sectionOf,
  summarise,
  type SummaryLine,
  validateResponse,
} from '@ccwis/engine-forms';
import { ActionBarComponent } from './action-bar.component';
import { fullWidth, sectionIcon } from './form-layout';
import { IconComponent } from './icon.component';
import { centsToDollars, dollarsToCents } from './form-money';
import { DocChecklistComponent } from './form-checklist.component';
import { FieldInfoComponent } from './field-info.component';
import { FormGridComponent, shownRows } from './form-grid.component';
import { RatingScaleComponent } from './form-rating.component';
import { focusAfterRender } from './form-focus';
import { FormRepeatComponent } from './form-repeat.component';
import {
  errorText,
  type FormRailModel,
  type FormUploadRequest,
  railModel,
  type StepDraft,
  stepItems,
  stepStatus,
  uploadRequest,
} from './form-stepper';
import { StepperComponent } from './record-parts.component';
import { SignaturePadComponent } from './signature-pad.component';

/** Increment 270: the field types whose `readOnly` disables the control. */
const READ_ONLY_CHOICES = new Set<string>(['radio', 'checkbox', 'select']);

export interface OptionItem {
  readonly key: string;
  readonly label: string;
}

/**
 * Increment 147: what the record the form is about supplies — values for prefilled fields
 * (`case.number`, `now`, …), starting rows for prefilled grids (`case.members`) and attributes of the
 * people a grid row can pick (age, client id), keyed by person id.
 */
export interface FormContext {
  readonly values?: Readonly<Record<string, FieldValue>>;
  readonly rows?: Readonly<Record<string, readonly GridRow[]>>;
  readonly attributes?: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

/**
 * Renders a form definition version and validates with the same engine the server runs
 * (engineering-standard §5.4). Required markers in words, inline errors tied to fields, an error
 * summary that links to each field, and server errors mapped onto the same fields (§5a Forms).
 */
@Component({
  selector: 'ds-form-renderer',
  imports: [
    ReactiveFormsModule,
    NgTemplateOutlet,
    FormGridComponent,
    SignaturePadComponent,
    ActionBarComponent,
    StepperComponent,
    RatingScaleComponent,
    DocChecklistComponent,
    FormRepeatComponent,
    FieldInfoComponent,
    IconComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './form-renderer.component.html',
  styleUrl: './form-renderer.component.css',
})
export class FormRendererComponent {
  readonly definition = input.required<FormDefinition>();
  readonly options = input<Readonly<Record<string, readonly OptionItem[]>>>({});
  /** 2026-11-06: fields that span both columns of the two-column layout. */
  protected readonly full = fullWidth;
  protected readonly icon = sectionIcon;
  readonly serverErrors = input<readonly ErrorDetail[]>([]);
  readonly submitLabel = input<string>('Save');
  readonly readOnly = input<boolean>(false);
  /** Saved answers to start from (editing a stored response). */
  readonly initial = input<FormResponse | null>(null);
  readonly submitted = output<FormResponse>();
  /**
   * An optional second action (for example "Save as draft"): emits the answers without the required
   * checks; answers that are given must still be valid.
   */
  readonly secondaryLabel = input<string>('');
  readonly secondary = output<FormResponse>();
  /**
   * Increment 142: the page is saving or reloading the record (its version is about to change); the
   * actions wait, so a save is never sent with the version that is being replaced.
   */
  readonly busy = input<boolean>(false);
  /** Increment 147: prefilled values, rows and person attributes from the record. */
  readonly context = input<FormContext>({});
  /**
   * Increment 173: answers the page sets while the form is open (the CJAMS CPS ID search fills the
   * CPS ID); the other answers keep what the worker typed.
   */
  readonly patch = input<FormResponse | null>(null);
  /** Increment 203, stepper forms: the draft button of the action bar. */
  readonly draftLabel = input<string>('Save draft');
  /** Increment 203 (A-9): a draft save from the current step (no required checks). */
  readonly stepSaved = output<StepDraft>();
  /** Increment 203 (A-18): a checklist document's Upload button; the host attaches the stored file. */
  readonly upload = output<FormUploadRequest>();
  /** Increment 240 (OOH-48): an info button per field key, saying where the value comes from. */
  readonly fieldInfo = input<Readonly<Record<string, string>>>({});

  private readonly injector = inject(Injector);
  protected readonly group = signal(new FormGroup<Record<string, FormControl<FieldValue | null>>>({}));
  protected readonly value = signal<FormResponse>({});
  protected readonly clientErrors = signal<readonly ErrorDetail[]>([]);
  protected readonly errors = computed(() => [...this.clientErrors(), ...this.serverErrors()]);
  protected readonly idPrefix = `f${Math.random().toString(36).slice(2, 8)}`;

  constructor() {
    effect(() => {
      const controls: Record<string, FormControl<FieldValue | null>> = {};
      // Increment 181: a multi-select saved with one value may come back as a string; keep a list.
      const initial = this.initial();
      const start = initial ? normaliseResponse(this.definition(), initial) : null;
      // Increment 203: a repeating section is one control (its entries), as a grid.
      for (const field of formFields(this.definition())) {
        if (field.type === 'guidance') continue;
        // Increment 147: prefilled from the record (read once, so a reload does not reset the answers).
        const saved = start?.[field.key] ?? untracked(() => this.prefilled(field)) ?? field.default; // 212
        const value =
          saved !== undefined
            ? saved
            : field.type === 'checkbox'
              ? false
              : field.type === 'multiselect' || field.type === 'grid' || field.type === 'checklist'
                ? []
                : null;
        // Increment 270: a read-only choice (radio, check box, select) is set by the record, not the
        // worker (the guardianship disclosure items 1-5); text and dates were already read-only.
        const locked = Boolean(field.readOnly) && READ_ONLY_CHOICES.has(field.type);
        controls[field.key] = new FormControl<FieldValue | null>({ value, disabled: locked });
      }
      const group = new FormGroup(controls);
      // Increment 270: the raw value, so a disabled (read-only) choice still counts.
      group.valueChanges.subscribe(() => this.value.set(group.getRawValue() as FormResponse));
      this.group.set(group);
      this.value.set(group.getRawValue() as FormResponse);
    });
    effect(() => {
      const patch = this.patch();
      if (patch) untracked(() => this.group().patchValue(patch as Record<string, FieldValue | null>));
    });
  }

  /** Increment 147: a prefilled field's value, or a prefilled grid's starting rows, from the context. */
  private prefilled(field: FieldDefinition): FieldValue | undefined {
    const ctx = this.context();
    if (field.type === 'grid' && field.prefillRows) {
      // Increment 209: a row keeps only the grid's columns (a context row carries every person
      // attribute, health included; a form stores only what it shows).
      const keys = (field.columns ?? []).map((c) => c.key);
      const rows = ctx.rows?.[field.prefillRows];
      return rows?.map((r) => Object.fromEntries(keys.filter((k) => k in r).map((k) => [k, r[k]!])));
    }
    return field.prefill ? (ctx.values?.[field.prefill] ?? undefined) : undefined;
  }

  /** Increment 147: the live scores of a scored form (CJAMS MFIRA index), or null. */
  protected readonly scores = computed(() => scoreForm(this.definition(), this.value()));

  /** The score columns shown with a field that is a scored item's row. */
  protected scoreFor(key: string): { label: string; value: number }[] | null {
    const s = this.scores();
    const row = s?.items[key];
    if (!s || !row) return null;
    return (this.definition().scoring?.columns ?? []).map((c) => ({
      label: c.label,
      value: row[c.key] ?? 0,
    }));
  }

  /** The total row, shown after the last scored item. */
  protected totalAfter(key: string): { label: string; value: number }[] | null {
    const scoring = this.definition().scoring;
    const s = this.scores();
    if (!s || !scoring || scoring.items.at(-1)?.key !== key) return null;
    return scoring.columns.map((c) => ({ label: c.label, value: s.totals[c.key] ?? 0 }));
  }

  /** Increment 183: the live summary a guidance field shows of the sections it names. */
  protected summaryLines(field: FieldDefinition): SummaryLine[] {
    return summarise(this.definition(), this.value(), field.summaryOf ?? [], this.optionLabel);
  }

  /** An option's label from the host's option lists, or its key. */
  private readonly optionLabel = (table: string, key: string): string =>
    this.options()[table]?.find((o) => o.key === key)?.label ?? key;

  protected setValue(key: string, value: FieldValue | null): void {
    this.group().controls[key]?.setValue(value);
  }

  /** CW-ASMT-008: the question has an answer (a radio choice the worker may clear). */
  protected answered(key: string): boolean {
    const v = this.value()[key];
    return v !== null && v !== undefined && v !== '';
  }

  protected text(key: string): string | null {
    const v = this.value()[key];
    return typeof v === 'string' && v ? v : null;
  }

  protected visible(field: FieldDefinition): boolean {
    return isVisible(field, this.value());
  }

  protected errorFor(key: string): string | null {
    return this.errors().find((e) => e.field === key)?.message ?? null;
  }

  /** The grid component reads cell errors through this. */
  protected readonly errorForFn = (key: string): string | null => this.errorFor(key);

  /** Increment 146: the summary names the grid cell (203: entry, document) an error is about. */
  protected summaryText(e: ErrorDetail): string {
    return errorText(this.definition(), e);
  }

  /** Increment 203: required now (`required`, or its `requiredWhen` condition holds). */
  protected isRequired(field: FieldDefinition): boolean {
    return isRequired(field, this.value());
  }

  protected numberOf(key: string): number | null {
    const v = this.value()[key];
    return typeof v === 'number' ? v : null;
  }

  /** Demo validation video 15b (B14): a currency answer (integer cents) shown in dollars. */
  protected dollarsOf(key: string): string {
    // What the worker typed stays as typed ("25.0" while typing 25.05) while it still means the value.
    const typed = this.moneyTyped[key];
    const v = this.value()[key];
    if (typed !== undefined && Object.is(dollarsToCents(typed), v ?? null)) return typed;
    return centsToDollars(v);
  }

  private readonly moneyTyped: Record<string, string> = {};

  protected setMoney(key: string, raw: string): void {
    this.moneyTyped[key] = raw;
    this.setValue(key, dollarsToCents(raw));
  }

  protected rowsOf(key: string): readonly GridRow[] {
    return gridRows(this.value()[key]);
  }

  /** Increment 203: asks the host to upload a checklist document; `attach` ticks it received. */
  protected askUpload(field: FieldDefinition, document: ChecklistDocument): void {
    const rows = () => this.rowsOf(field.key);
    this.upload.emit(uploadRequest(field.key, document, rows, (r) => this.setRows(field.key, r)));
  }

  // Increment 203 (A-9, A-11, D form notes): stepper mode and the form rail.
  private readonly allowed = (table: string) => (this.options()[table] ?? []).map((o) => o.key);
  private readonly stepPick = signal('');
  private readonly progress = computed(() => {
    const def = this.definition();
    const problems = def.stepper ? definitionProblems(def) : [];
    if (problems.length) throw new Error(`Form ${def.key} cannot be shown: ${problems.join('; ')}`);
    return formProgress(def, this.normalise(this.value()), this.allowed);
  });
  private readonly tried = signal(false);
  /** The current step's section key (the first section until the worker moves). */
  readonly currentStep = computed(() => {
    const keys = this.definition().sections.map((s) => s.key);
    return keys.includes(this.stepPick()) ? this.stepPick() : (keys[0] ?? '');
  });
  protected readonly stepIndex = computed(() =>
    this.definition().sections.findIndex((s) => s.key === this.currentStep()),
  );
  protected readonly steps = computed(() => stepItems(this.progress(), this.tried()));
  protected readonly doneSteps = computed(() =>
    this.progress().steps.flatMap((s) => (s.done ? [s.key] : [])),
  );
  protected readonly barStatus = computed(() => stepStatus(this.progress(), this.stepIndex()));
  /** The form rail's model, for `<ds-form-rail [model]="form.rail()">`. */
  readonly rail = computed<FormRailModel>(() =>
    railModel(this.definition(), this.progress(), this.optionLabel),
  );

  protected goTo(step: string, focus = false): void {
    this.stepPick.set(step);
    if (focus) focusAfterRender(this.injector, `${this.idPrefix}-step-${step}`);
  }

  protected move(by: number): void {
    const next = this.definition().sections[this.stepIndex() + by];
    if (next) this.goTo(next.key, true);
  }

  /** Moves to the answer behind an error or a missing item, switching step first; focus goes there. */
  jumpTo(field: string): void {
    const section = sectionOf(this.definition(), field);
    if (this.definition().stepper && section) this.stepPick.set(section.key);
    focusAfterRender(this.injector, this.fieldId(field));
  }

  protected jump(event: Event, field: string): void {
    if (!this.definition().stepper) return;
    event.preventDefault();
    this.jumpTo(field);
  }

  /** Increment 203: a draft save of the current step; answers given must be valid, none are required. */
  protected saveStep(): void {
    const response = this.draft();
    if (response) this.stepSaved.emit({ section: this.currentStep(), response });
  }

  protected setRows(key: string, rows: GridRow[]): void {
    this.group().controls[key]?.setValue(rows);
  }

  /** Increment 146: what a decision field shows (the worker's choice, else the table's result). */
  protected decided(field: FieldDefinition): string | null {
    return liveDecision(this.definition(), field, this.value());
  }

  protected chosen(field: FieldDefinition): boolean {
    return manualChoice(field, this.value()) !== null;
  }

  protected canChoose(field: FieldDefinition, option: string): boolean {
    return !this.readOnly() && (field.decision?.manual ?? []).includes(option);
  }

  protected choose(key: string, option: string | null): void {
    this.group().controls[key]?.setValue(option);
  }

  protected fieldId(key: string): string {
    return `${this.idPrefix}-${key}`;
  }

  protected isPicked(key: string, option: string): boolean {
    const v = this.value()[key];
    return Array.isArray(v) ? v.includes(option) : v === option;
  }

  protected toggle(key: string, option: string, on: boolean): void {
    const control = this.group().controls[key];
    if (!control) return;
    const v = control.value;
    const current = Array.isArray(v) ? (v as readonly string[]) : typeof v === 'string' && v ? [v] : [];
    control.setValue(
      on ? [...current.filter((x) => x !== option), option] : current.filter((x) => x !== option),
    );
  }

  protected optionsFor(field: FieldDefinition): readonly OptionItem[] {
    const table = optionTable(field);
    return table ? (this.options()[table] ?? []) : [];
  }

  protected submit(): void {
    if (this.busy()) return;
    const response = this.normalise(this.group().getRawValue() as FormResponse);
    const problems = validateResponse(this.definition(), response, this.allowed);
    this.clientErrors.set(problems);
    this.tried.set(true);
    if (problems.length === 0) {
      this.submitted.emit(response);
    } else {
      focusAfterRender(this.injector, `${this.idPrefix}-summary`, false);
    }
  }

  protected saveSecondary(): void {
    const response = this.draft();
    if (response) this.secondary.emit(response);
  }

  /** The answers for a draft save (answers given must be valid; none are required), or null. */
  private draft(): FormResponse | null {
    if (this.busy()) return null;
    const response = this.normalise(this.group().getRawValue() as FormResponse);
    const problems = validateResponse(this.definition(), response, this.allowed).filter(
      (p) => p.code !== 'REQUIRED',
    );
    this.clientErrors.set(problems);
    if (problems.length === 0) return response;
    focusAfterRender(this.injector, `${this.idPrefix}-summary`, false);
    return null;
  }

  /** Inputs give strings; numbers and currency are converted before validation. */
  private normalise(response: FormResponse): FormResponse {
    const out: Record<string, FieldValue | undefined> = { ...response };
    for (const field of this.definition().sections.flatMap((s) => s.fields)) {
      const raw = response[field.key];
      if ((field.type === 'number' || field.type === 'currency') && typeof raw === 'string') {
        out[field.key] = raw === '' ? null : Number(raw);
      }
      // Increment 146: a generated grid submits one row per item that applies now.
      if (field.type === 'grid' && field.rowsFrom)
        out[field.key] = shownRows(field, this.definition(), response).map((r) => r.row);
    }
    return out;
  }
}
