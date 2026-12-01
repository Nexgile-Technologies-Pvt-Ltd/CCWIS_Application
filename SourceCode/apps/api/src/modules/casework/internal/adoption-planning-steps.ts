import { NotFoundError, ValidationError } from '@ccwis/contracts';
import { type FormResponse, missingRequired } from '@ccwis/engine-forms';
import { type DecisionTable, evaluate } from '@ccwis/engine-rules';
import { ADOPTION_PLANNING_COMPLETE, ADOPTION_PLANNING_NOTICES } from '@ccwis/model';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { FormResponses } from '../../forms/forms.api.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import type { AcaStatusFact } from '../casework.api.js';
import type { AdoptionRow } from './adoption-checks.js';

/** Increment 281: the sub-step completeness and the notices tables, and the messages. */
export const PLANNING_COMPLETE_TABLE = 'casework.adoption-planning-complete';
export const PLANNING_NOTICES_TABLE = 'casework.adoption-planning-notices';
export const DISCLOSURE_FORM = 'casework.adoption-disclosure';
export const PLANNING_SUBMITTED = 'Adoption checklist submitted for approval successfully.';
export const PLANNING_APPROVED = 'Adoption planning is approved successfully.';
export const PLANNING_DENIED = 'Adoption planning is denied and returned to the worker.';
/** The rich-text answers of the planning form (HTML, sanitised on save). */
export const PLANNING_RICH_TEXT = ['effortsNotes', 'history'] as const;

/** One sub-step of the adoption planning stop (`casework.adoption-planning-complete`). */
export interface SubStepRow {
  readonly key: string;
  readonly order: number;
  readonly label: string;
  /** The planning cannot be submitted until the sub-step is complete. */
  readonly required: boolean;
  readonly condition: string;
}
export interface SubStepState extends Omit<SubStepRow, 'condition'> {
  readonly complete: boolean;
}

async function rows(tx: Tx, defs: DefinitionReader, table: string, fallback: DecisionTable) {
  try {
    return (await defs.decide(tx, table, { program: 'adoption' })).outputs;
  } catch (err) {
    // A tenant provisioned before increment 281 uses the product default.
    if (!(err instanceof NotFoundError)) throw err;
    return evaluate(fallback, { program: 'adoption' }).outputs;
  }
}

/** The sub-steps in order. */
export async function subStepRows(tx: Tx, defs: DefinitionReader): Promise<SubStepRow[]> {
  return (await rows(tx, defs, PLANNING_COMPLETE_TABLE, ADOPTION_PLANNING_COMPLETE))
    .map((o) => ({
      key: String(o['subStep'] ?? ''),
      order: Number(o['order'] ?? 0),
      label: String(o['label'] ?? ''),
      required: Number(o['required'] ?? 0) === 1,
      condition: String(o['condition'] ?? ''),
    }))
    .filter((r) => r.key)
    .sort((a, b) => a.order - b.order);
}

/** An answer is given when it is ticked, filled in, or a list with an entry. */
export function given(value: unknown): boolean {
  if (value === null || value === undefined || value === false) return false;
  if (typeof value === 'string') return value.replace(/<[^>]*>/g, '').trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

/**
 * Whether a completeness condition holds: `;` separates conditions that must all hold, `|`
 * alternatives, `+` answers that must all be given; `@fact` names a fact. An empty condition holds.
 */
export function conditionMet(
  condition: string,
  answers: FormResponse,
  facts: Readonly<Record<string, boolean>>,
): boolean {
  return condition
    .split(';')
    .map((c) => c.trim())
    .filter(Boolean)
    .every((c) =>
      c.split('|').some((alt) =>
        alt
          .split('+')
          .map((t) => t.trim())
          .filter(Boolean)
          .every((t) => (t.startsWith('@') ? Boolean(facts[t.slice(1)]) : given(answers[t]))),
      ),
    );
}

export function subStepStates(
  steps: readonly SubStepRow[],
  answers: FormResponse,
  facts: Readonly<Record<string, boolean>>,
): SubStepState[] {
  return steps.map(({ condition, ...s }) => ({ ...s, complete: conditionMet(condition, answers, facts) }));
}

/** The required sub-steps not complete (ADP3-5), except those named in `except`. */
export function incompleteRequired(states: readonly SubStepState[], except: readonly string[] = []) {
  return states.filter((s) => s.required && !s.complete && !except.includes(s.key));
}

/** "Please complete the following sub-steps to proceed: Adoption efforts" (ADP3-5), refused. */
export function assertPlanningComplete(states: readonly SubStepState[], except: readonly string[]): void {
  const missing = incompleteRequired(states, except);
  if (!missing.length) return;
  const message = `Please complete the following sub-steps to proceed: ${missing.map((m) => m.label).join(', ')}`;
  throw new ValidationError(
    message,
    missing.map((m) => ({ field: m.key, code: 'PLANNING_INCOMPLETE', message: m.label })),
  );
}

export interface PlanningDeps {
  readonly defs: DefinitionReader;
  readonly responses: FormResponses;
  readonly aca: (tx: Tx, caseId: string, childPersonId: string) => Promise<AcaStatusFact | null>;
}

/** The disclosure checklist's required answers still missing (D14: "N answers missing"). */
export async function disclosureMissing(tx: Tx, defs: DefinitionReader, answers: FormResponse | null) {
  const { definition } = await defs.form(tx, DISCLOSURE_FORM);
  return missingRequired(definition, answers ?? {}).length;
}

/** D14: the draft's message. */
export function draftMessage(missing: number): string {
  return missing
    ? `Saved as a draft; ${missing} answer${missing === 1 ? '' : 's'} missing.`
    : 'Adoption checklist saved.';
}

/**
 * ADP3-5, ADP3-14: the planning can be submitted when the disclosure checklist is fully answered and
 * every other required sub-step is complete.
 */
export async function assertSubmittable(tx: Tx, deps: PlanningDeps, row: AdoptionRow): Promise<void> {
  const state = await planningState(tx, deps, row);
  const n = state.disclosureMissing;
  if (row.disclosureResponseId && n > 0)
    throw new ValidationError(
      `Answer every item of the disclosure checklist: ${n} answer${n === 1 ? '' : 's'} missing.`,
      [{ field: 'disclosure', code: 'REQUIRED', message: 'Please select Yes/No' }],
    );
  assertPlanningComplete(state.subSteps, ['disclosure']);
}

/** The planning answers, the disclosure answers, the ACA status and each sub-step's state. */
export async function planningState(tx: Tx, deps: PlanningDeps, row: AdoptionRow) {
  const answers = row.planningResponseId ? (await deps.responses.get(tx, row.planningResponseId)).answers : {};
  const disclosure = row.disclosureResponseId
    ? (await deps.responses.get(tx, row.disclosureResponseId)).answers
    : null;
  const aca = await deps.aca(tx, row.caseId, row.childPersonId);
  const missing = await disclosureMissing(tx, deps.defs, disclosure);
  const facts = {
    'aca-approved': aca?.status === 'approved',
    'disclosure-answered': Boolean(disclosure) && missing === 0,
  };
  const subSteps = subStepStates(await subStepRows(tx, deps.defs), answers, facts);
  return { answers, disclosure, disclosureMissing: missing, aca, subSteps };
}

/**
 * The planning notices that apply (ADP1-35, ADP3-10; D15): the child is not in a resource home (no
 * current placement, or its setting is not one of the table's resource-home settings), adoption
 * efforts not complete, emotional ties not complete.
 */
export async function planningNotices(
  tx: Tx,
  defs: DefinitionReader,
  placementSetting: string | null,
  states: readonly SubStepState[],
): Promise<{ key: string; message: string }[]> {
  const done = (k: string) => states.find((s) => s.key === k)?.complete ?? true;
  const out: { key: string; message: string }[] = [];
  for (const o of await rows(tx, defs, PLANNING_NOTICES_TABLE, ADOPTION_PLANNING_NOTICES)) {
    const key = String(o['notice'] ?? '');
    const message = String(o['message'] ?? '');
    const settings = String(o['settings'] ?? '')
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean);
    const applies =
      key === 'resource-home'
        ? !placementSetting || !settings.includes(placementSetting)
        : key === 'reasonable-efforts'
          ? !done('efforts')
          : key === 'emotional-ties'
            ? !done('ties')
            : false;
    if (applies && message) out.push({ key, message });
  }
  return out;
}
