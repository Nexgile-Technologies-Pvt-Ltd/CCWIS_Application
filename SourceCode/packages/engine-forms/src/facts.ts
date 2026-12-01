import { evaluate, type Scalar } from '@ccwis/engine-rules';
import { gridRows } from './grid.js';
import { scoreFacts } from './scoring.js';
import type { FactRule, FieldDefinition, FormDefinition, FormResponse } from './types.js';
import { isEmpty } from './values.js';

function fact(rule: FactRule, response: FormResponse): boolean {
  if ('anyOf' in rule) return rule.anyOf.some((k) => response[k] === rule.equals);
  if ('filled' in rule) return !isEmpty(response[rule.filled]);
  const { grid, signature, notSigning, counts } = rule.signedByAll;
  const rows = gridRows(response[grid]);
  return (
    rows.length > 0 &&
    rows.every(
      (row) =>
        !isEmpty(row[signature]) ||
        !notSigning.some((k) => row[k] === true) ||
        counts.some((k) => row[k] === true),
    )
  );
}

/** The facts the form derives from its answers (increment 146), for its decision table. */
export function deriveFacts(def: FormDefinition, response: FormResponse): Record<string, boolean> {
  return Object.fromEntries(Object.entries(def.facts ?? {}).map(([k, r]) => [k, fact(r, response)]));
}

/**
 * Every fact the form's decision table is evaluated with: the derived facts and (increment 147) the
 * scores and scored level of a scored form (the MFIRA final risk level).
 */
export function formFacts(def: FormDefinition, response: FormResponse): Record<string, Scalar> {
  return { ...deriveFacts(def, response), ...scoreFacts(def, response) };
}

/** The form's decision field, if it has one. */
export function decisionField(def: FormDefinition): FieldDefinition | undefined {
  return def.sections.flatMap((s) => s.fields).find((f) => f.type === 'decision' && f.decision);
}

/** The worker's own choice on a decision field (one of its manual options), or null. */
export function manualChoice(field: FieldDefinition, response: FormResponse): string | null {
  const v = response[field.key];
  return typeof v === 'string' && (field.decision?.manual ?? []).includes(v) ? v : null;
}

/**
 * What the decision field shows while the form is filled in: the worker's own choice, else the
 * attached decision table's result for the derived facts (null when the table is not attached).
 */
export function liveDecision(def: FormDefinition, field: FieldDefinition, response: FormResponse) {
  const manual = manualChoice(field, response);
  if (manual) return manual;
  const table = field.decision?.resolved;
  if (!table || !field.decision) return null;
  try {
    const out = evaluate(table, formFacts(def, response)).outputs[0]?.[field.decision.output];
    return out === undefined || out === null ? null : String(out);
  } catch {
    return null;
  }
}
