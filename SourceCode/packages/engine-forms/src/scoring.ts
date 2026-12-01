import { type DecisionTable, evaluate, type Scalar } from '@ccwis/engine-rules';
import type { FieldDefinition, FormDefinition, FormResponse } from './types.js';
import { isEmpty, visibleBy } from './values.js';

/** Increment 147: a form's live scores (CJAMS MFIRA neglect/abuse index). */
export interface FormScores {
  /** Per item (keyed by the field the row is shown with): per column. */
  readonly items: Readonly<Record<string, Readonly<Record<string, number>>>>;
  readonly totals: Readonly<Record<string, number>>;
  /** The scored level from the level table, or null when it is not attached. */
  readonly level: string | null;
}

function answersOf(field: FieldDefinition | undefined, response: FormResponse): string[] {
  if (!field || !visibleBy(field.visibleWhen, response)) return [];
  const value = response[field.key];
  if (isEmpty(value) || value === false) return [];
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string');
  return [String(value)];
}

function points(table: DecisionTable, item: string, answer: string, columns: readonly string[]) {
  try {
    const out = evaluate(table, { item, answer }).outputs[0] ?? {};
    return Object.fromEntries(columns.map((c) => [c, Number(out[c] ?? 0) || 0]));
  } catch {
    return Object.fromEntries(columns.map((c) => [c, 0]));
  }
}

/**
 * The scores of a response with the form's attached tables (the browser while it is filled in, the
 * server with the effective tables): each item's answers' points summed per column, the totals, and
 * the level for the totals. Null when the form has no scoring or its points table is not attached.
 */
export function scoreForm(def: FormDefinition, response: FormResponse): FormScores | null {
  const scoring = def.scoring;
  const table = scoring?.resolved?.points;
  if (!scoring || !table) return null;
  const fields = new Map(def.sections.flatMap((s) => s.fields).map((f) => [f.key, f]));
  const columns = scoring.columns.map((c) => c.key);
  const totals: Record<string, number> = Object.fromEntries(columns.map((c) => [c, 0]));
  const items: Record<string, Record<string, number>> = {};
  // Increment 208: how many answers scored in each column (for an `average` column).
  const scored: Record<string, number> = Object.fromEntries(columns.map((c) => [c, 0]));
  for (const item of scoring.items) {
    const row: Record<string, number> = Object.fromEntries(columns.map((c) => [c, 0]));
    for (const key of item.fields)
      for (const answer of answersOf(fields.get(key), response)) {
        const p = points(table, key, answer, columns);
        for (const c of columns) {
          row[c] = (row[c] ?? 0) + (p[c] ?? 0);
          if ((p[c] ?? 0) > 0) scored[c] = (scored[c] ?? 0) + 1;
        }
      }
    for (const c of columns) totals[c] = (totals[c] ?? 0) + (row[c] ?? 0);
    items[item.key] = row;
  }
  for (const c of scoring.columns)
    if (c.average) {
      const n = scored[c.key] ?? 0;
      totals[c.key] = n ? Math.round(((totals[c.key] ?? 0) / n) * 10) / 10 : 0;
    }
  let level: string | null = null;
  if (scoring.resolved?.level)
    try {
      const out = evaluate(scoring.resolved.level, totals).outputs[0]?.['level'];
      level = out === undefined || out === null ? null : String(out);
    } catch {
      level = null;
    }
  return { items, totals, level };
}

/** The facts the scores add for a decision table: the level under the configured name, and the totals. */
export function scoreFacts(def: FormDefinition, response: FormResponse): Record<string, Scalar> {
  const scores = scoreForm(def, response);
  if (!scores || !def.scoring) return {};
  return { ...scores.totals, [def.scoring.fact]: scores.level };
}
