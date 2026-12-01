import type { ErrorDetail } from '@ccwis/contracts';
import { decisionField, liveDecision } from './facts.js';
import { validateResponse } from './form.js';
import { sectionFields } from './repeat.js';
import { type FormScores, scoreForm } from './scoring.js';
import type {
  FieldDefinition,
  FormDefinition,
  FormResponse,
  OptionResolver,
  SectionDefinition,
} from './types.js';
import { isEmpty } from './values.js';

/** Increment 203: field types a repeating section's entries cannot hold (one value per field only). */
const NOT_REPEATABLE = new Set(['grid', 'checklist', 'multiselect', 'signature', 'decision']);

/**
 * Increment 203: what is wrong with a definition's use of the stepper, scale, checklist and
 * repeating-section features (empty when it is sound). A unit test of each form that uses them
 * asserts this is empty; the renderer refuses a stepper form that is not.
 */
export function definitionProblems(def: FormDefinition): string[] {
  const out: string[] = [];
  const last = def.sections.length - 1;
  def.sections.forEach((s, i) => {
    if (def.stepper && !s.icon) out.push(`Step ${s.key} has no icon`);
    if (def.stepper && s.approval && i !== last) out.push(`Approval step ${s.key} is not the last step`);
    for (const f of s.fields) {
      if (s.repeat && NOT_REPEATABLE.has(f.type))
        out.push(`Field ${f.key} (${f.type}) cannot be in the repeating section ${s.key}`);
      for (const c of [f, ...(f.columns ?? [])]) {
        if (c.type === 'rating' && !c.scale?.anchors.length) out.push(`Rating ${c.key} has no scale`);
        if (c.type === 'checklist' && !c.documents?.length) out.push(`Checklist ${c.key} lists no documents`);
      }
    }
  });
  return out;
}

/** The section an error (or a field id `field`, `grid.row.column`) belongs to. */
export function sectionOf(def: FormDefinition, field: string): SectionDefinition | undefined {
  const key = field.split('.')[0];
  return def.sections.find((s) => (s.repeat ? s.key === key : s.fields.some((f) => f.key === key)));
}

/** Increment 203 (A-11): a missing required answer, with the section (step) it is in. */
export interface MissingItem {
  readonly field: string;
  readonly section: string;
  readonly message: string;
}

/** The required answers still missing, in form order (validation's REQUIRED errors). */
export function missingRequired(
  def: FormDefinition,
  response: FormResponse,
  options: OptionResolver = () => [],
): MissingItem[] {
  return toMissing(def, validateResponse(def, response, options));
}

function toMissing(def: FormDefinition, errors: readonly ErrorDetail[]): MissingItem[] {
  return errors
    .filter((e) => e.code === 'REQUIRED' && e.field)
    .map((e) => ({
      field: e.field ?? '',
      section: sectionOf(def, e.field ?? '')?.key ?? '',
      message: e.message,
    }));
}

/** Increment 203 (A-9): one step's state for the step list. */
export interface StepState {
  readonly key: string;
  readonly label: string;
  readonly icon: string;
  readonly approval: boolean;
  /** Required answers missing in the step. */
  readonly missing: number;
  /** Answers in the step that are not valid. */
  readonly invalid: number;
  /** The worker has answered something in the step (prefilled and read-only fields do not count). */
  readonly answered: boolean;
  /** Answered, with nothing missing or invalid: the step list shows a tick. */
  readonly done: boolean;
}

function answered(field: FieldDefinition, response: FormResponse): boolean {
  if (field.type === 'guidance' || field.readOnly || field.prefill) return false;
  const v = response[field.key];
  return !isEmpty(v) && v !== false;
}

/** The state of every step from the answers and the validation errors. */
export function stepStates(
  def: FormDefinition,
  response: FormResponse,
  options: OptionResolver = () => [],
  errors: readonly ErrorDetail[] = validateResponse(def, response, options),
): StepState[] {
  return def.sections.map((s) => {
    const mine = errors.filter((e) => sectionOf(def, e.field ?? '')?.key === s.key);
    const missing = mine.filter((e) => e.code === 'REQUIRED').length;
    const invalid = mine.length - missing;
    const any = sectionFields(s).some((f) => answered(f, response));
    return {
      key: s.key,
      label: s.label,
      icon: s.icon ?? '',
      approval: !!s.approval,
      missing,
      invalid,
      answered: any,
      done: any && mine.length === 0,
    };
  });
}

/**
 * Increment 203 (D form notes): the engine's part of the form rail — the live scores and scored
 * level, the decision field's live value, the missing required answers and the step states. The
 * host adds the linked follow-ups and the approval trail.
 */
export interface FormProgress {
  readonly scores: FormScores | null;
  readonly decision: { readonly field: string; readonly label: string; readonly value: string | null } | null;
  readonly missing: readonly MissingItem[];
  readonly steps: readonly StepState[];
}

export function formProgress(
  def: FormDefinition,
  response: FormResponse,
  options: OptionResolver = () => [],
): FormProgress {
  const errors = validateResponse(def, response, options);
  const field = decisionField(def);
  return {
    scores: scoreForm(def, response),
    decision: field
      ? { field: field.key, label: field.label, value: liveDecision(def, field, response) }
      : null,
    missing: toMissing(def, errors),
    steps: stepStates(def, response, options, errors),
  };
}
