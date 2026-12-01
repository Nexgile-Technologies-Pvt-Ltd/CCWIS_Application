import { ValidationError } from '@ccwis/contracts';
import {
  decisionField,
  type FormDefinition,
  formFacts,
  type FormResponse,
  manualChoice,
  ratingSummary,
} from '@ccwis/engine-forms';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { type DecisionResult, type DecisionTable, evaluate, type Scalar } from '@ccwis/engine-rules';

/** The part of the definition reader assessments need (kept local: workflow.api re-exports this file). */
interface DefinitionReader {
  decide(tx: Tx, key: string, facts: Readonly<Record<string, Scalar>>): Promise<DecisionResult>;
  rule(tx: Tx, key: string): Promise<DecisionTable>;
}

/**
 * Increment 146/147: the form with the effective tables its live parts use attached — a decision
 * field's table and a scored form's points and level tables — so the browser shows the decision and
 * the scores with the rules the server applies, and the server works the result out the same way.
 */
export async function resolveForm(tx: Tx, defs: DefinitionReader, definition: FormDefinition) {
  const sections = await Promise.all(
    definition.sections.map(async (s) => ({
      ...s,
      fields: await Promise.all(
        s.fields.map(async (f) =>
          f.type === 'decision' && f.decision
            ? { ...f, decision: { ...f.decision, resolved: await defs.rule(tx, f.decision.table) } }
            : f,
        ),
      ),
    })),
  );
  const scoring = definition.scoring
    ? {
        ...definition.scoring,
        resolved: {
          points: await defs.rule(tx, definition.scoring.points),
          level: await defs.rule(tx, definition.scoring.level),
        },
      }
    : undefined;
  // Increment 212: the rating summary's rule box (the CANS QI box) with its effective table.
  const summary = definition.ratingSummary;
  const rule = summary?.rule;
  const rated =
    summary && rule
      ? { ...summary, rule: { ...rule, resolved: await defs.rule(tx, rule.table) } }
      : undefined;
  return {
    ...definition,
    sections,
    ...(scoring ? { scoring } : {}),
    ...(rated ? { ratingSummary: rated } : {}),
  };
}

/** Increment 212: results worked out from the form's decision field (its table, or the worker's choice). */

/** Increment 212: a CANS result in words — the actionable needs (rated 2 or 3) of its rating summary. */
export function cansResult(definition: FormDefinition, answers: FormResponse): string {
  const summary = ratingSummary(definition, answers);
  if (!summary) return '';
  const { action, immediate } = summary.actionable;
  const total = action + immediate;
  return `${total} actionable need${total === 1 ? '' : 's'} (${immediate} immediate)`;
}

/** What the assessment catalogue configures for a template (increment 91; CJAMS assessment templates). */
export interface CatalogueEntry {
  readonly template: string;
  readonly form: string;
  /** What it counts as for completion: safety or risk. */
  readonly category: string;
  readonly dueDays: number;
  readonly perChild: boolean;
  /**
   * How the result is worked out: safe-c, mfira or (increment 211) decision — the form's decision
   * field — or '' (the answer named decision or riskLevel).
   */
  readonly result: string;
  /** Increment 147: the supervisor enters a reviewed date on approval (CJAMS MFIRA). */
  readonly reviewedDate: boolean;
  /** Increment 154: a read-only legacy template (CJAMS row without a launch icon): listed, never started. */
  readonly legacy: boolean;
  /** Increment 154: false for a licensed instrument the agency has not enabled: not listed, not started. */
  readonly enabled: boolean;
  /** Increment 201 (A-4): no supervisor approval; Completed on save. */
  readonly noApproval: boolean;
  /** Increment 201 (A-3): the program areas it is offered to (empty: every case). */
  readonly programAreas: readonly string[];
  /** Increment 201 (A-6): due again N months after the last approved instance (0: never). */
  readonly reassessEveryMonths: number;
  /** Increment 201: the purpose group (code table assessment-group). */
  readonly group: string;
}

export async function catalogueEntry(
  tx: Tx,
  defs: DefinitionReader,
  template: string,
): Promise<CatalogueEntry> {
  const out = (await defs.decide(tx, 'assessment.catalogue', { template })).outputs[0];
  if (!out) throw new ValidationError(`No assessment template ${template} is configured.`);
  return {
    template,
    form: String(out['form']),
    category: String(out['category'] ?? ''),
    dueDays: Number(out['dueDays'] ?? 0),
    perChild: out['perChild'] === true,
    result: String(out['result'] ?? ''),
    reviewedDate: out['reviewedDate'] === true,
    legacy: out['legacy'] === true,
    // Catalogues from before increment 154 have no `enabled` output: every template is offered.
    enabled: out['enabled'] !== false,
    // Catalogues from before increment 201 (v3) have none of these: approval, every case, no recurrence.
    noApproval: out['noApproval'] === true,
    programAreas: String(out['programAreas'] ?? '')
      .split(',')
      .map((a) => a.trim())
      .filter(Boolean),
    reassessEveryMonths: Number(out['reassessEveryMonths'] ?? 0),
    group: String(out['group'] ?? ''),
  };
}

/**
 * Increment 154: the catalogue entry of a template a worker starts — refused for a read-only legacy
 * template and for a licensed instrument the agency has not enabled.
 */
export async function startableEntry(
  tx: Tx,
  defs: DefinitionReader,
  template: string,
): Promise<CatalogueEntry> {
  const entry = await catalogueEntry(tx, defs, template);
  if (entry.legacy)
    throw new ValidationError('This is a read-only legacy assessment template; it cannot be started.', [
      { field: 'template', code: 'LEGACY_TEMPLATE', message: 'Legacy templates are view only.' },
    ]);
  if (!entry.enabled)
    throw new ValidationError('Your agency has not enabled this assessment template.', [
      { field: 'template', code: 'NOT_ENABLED', message: 'The agency has not enabled this template.' },
    ]);
  return entry;
}

/** The category (safety, risk) of each assessment type, for completion checks. */
export async function categories(tx: Tx, defs: DefinitionReader, types: readonly string[]) {
  const out = new Map<string, string>();
  for (const t of new Set(types)) {
    const o = (await defs.decide(tx, 'assessment.catalogue', { template: t })).outputs[0];
    // Types from before the catalogue are their own category (safety, risk).
    out.set(t, String(o?.['category'] ?? t));
  }
  return out;
}

/**
 * The result of an assessment from its answers (increment 91). SAFE-C: the safety decision from the
 * danger influences, the signed plan and the unsafe reasons (assessment.safe-c-decision). MFIRA:
 * the neglect and abuse scores from each answer's points (assessment.mfira-points), the scored
 * level (assessment.mfira-level) and the overrides (assessment.mfira-final). Increment 212: the
 * lethality screen's "Check one" (assessment.dv-lethality-result from the scored level, or the
 * screener's "first responder belief"); CANS and CANS-F: the actionable needs in words. Others: the
 * answer the form names decision or riskLevel.
 */
export async function assessmentResult(
  tx: Tx,
  defs: DefinitionReader,
  entry: CatalogueEntry,
  definition: FormDefinition,
  answers: FormResponse,
): Promise<string> {
  if (entry.result === 'cans') return cansResult(definition, answers);
  if (DECIDED_RESULTS.has(entry.result)) {
    // Increment 146/147: the decision field's table, evaluated with every fact the form derives (the
    // SAFE-C signed plan, dangers and reasons; the MFIRA scored level from the item points and the
    // overrides); the SAFE-C worker may choose unsafe. The same functions the browser shows live.
    // Increment 211: `decision` is the same for any form (the reassessment, the out-of-home safety
    // assessment), and the answers its decisions make required are checked first.
    const resolved = await resolveForm(tx, defs, definition);
    const field = decisionField(resolved);
    if (!field?.decision) throw new ValidationError(`Form ${definition.key} has no decision field.`);
    const facts = formFacts(resolved, answers);
    await checkDecisionAnswers(tx, defs, resolved, facts, answers);
    const manual = manualChoice(field, answers);
    if (manual) return manual;
    const out = await defs.decide(tx, field.decision.table, facts);
    return String(out.outputs[0]?.[field.decision.output] ?? '');
  }
  return String(answers['decision'] ?? answers['riskLevel'] ?? '');
}

/** How the result is worked out from the form's decision field (the catalogue's `result`). */
const DECIDED_RESULTS = new Set(['safe-c', 'mfira', 'decision', 'dv-lethality']);

/** Increment 211b: the decision table of answers that decisions make required (product default). */
export const DECISION_ANSWER_CHECKS = 'assessment.decision-answer-checks';

/** The value of each decision field the names list: the worker's own choice, else its table's output. */
export async function decisionValues(
  tx: Tx,
  defs: DefinitionReader,
  definition: FormDefinition,
  facts: Readonly<Record<string, Scalar>>,
  answers: FormResponse,
  names?: readonly string[],
): Promise<Record<string, Scalar>> {
  const out: Record<string, Scalar> = {};
  for (const f of definition.sections.flatMap((s) => s.fields)) {
    if (f.type !== 'decision' || !f.decision || (names && !names.includes(f.key))) continue;
    const manual = manualChoice(f, answers);
    const decided =
      manual ?? (await defs.decide(tx, f.decision.table, facts)).outputs[0]?.[f.decision.output];
    out[f.key] = decided ?? null;
  }
  return out;
}

/**
 * Increment 211b (the reassessment's "if recommended decision and planned action do not match,
 * explain why"): the answer `assessment.decision-answer-checks` says a decision makes required is
 * refused when empty. Its inputs are the form key, then any decision field or answer by key (one
 * that is not given is null); its outputs `requires` (the answer, '' for none) and `message`. An
 * agency configuration without the table checks nothing.
 */
async function checkDecisionAnswers(
  tx: Tx,
  defs: DefinitionReader,
  definition: FormDefinition,
  facts: Readonly<Record<string, Scalar>>,
  answers: FormResponse,
): Promise<void> {
  const table = await defs.rule(tx, DECISION_ANSWER_CHECKS).catch(() => null);
  if (!table) return;
  const given: Record<string, Scalar> = { form: definition.key };
  for (const name of table.inputs) {
    const v = answers[name];
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') given[name] = v;
  }
  Object.assign(given, await decisionValues(tx, defs, definition, facts, answers, table.inputs));
  const out = evaluate(table, Object.fromEntries(table.inputs.map((i) => [i, given[i] ?? null])));
  const requires = String(out.outputs[0]?.['requires'] ?? '');
  const value = requires ? answers[requires] : undefined;
  if (!requires || (typeof value === 'string' ? value.trim() : value)) return;
  const message = String(out.outputs[0]?.['message'] ?? '') || `${requires} is required`;
  throw new ValidationError('Check the highlighted answers.', [
    { field: requires, code: 'REQUIRED', message },
  ]);
}
