import { evaluate } from '@ccwis/engine-rules';
import { gridRows } from './grid.js';
import type {
  FieldDefinition,
  FormDefinition,
  FormResponse,
  RatingSummaryRow,
  RatingSummarySource,
} from './types.js';

/** Increment 212: one row of the summary with the labels of the items it lists. */
export interface RatingSummaryLine {
  readonly key: string;
  readonly label: string;
  readonly group: string;
  readonly items: readonly string[];
}

/** Increment 212: a value of the summary's rule box, worked out or entered by hand. */
export interface RatingSummaryValue {
  readonly key: string;
  readonly label: string;
  readonly codeTable: string;
  /** The entered value, else the rule's; null when neither is there (the rule is not attached). */
  readonly value: string | null;
  /** True when the value was entered by hand (the rule's value is the fallback otherwise). */
  readonly manual: boolean;
}

/** Increment 212: the read-only rating summary of a response (the CANS Summary Sheet). */
export interface RatingSummary {
  readonly lines: readonly RatingSummaryLine[];
  /** The number of items each row lists, by row key (the rule's facts). */
  readonly counts: Readonly<Record<string, number>>;
  /** The items in rows marked actionable: rated 2 (action) and rated 3 (immediate). */
  readonly actionable: { readonly action: number; readonly immediate: number };
  readonly rule: { readonly label: string; readonly values: readonly RatingSummaryValue[] } | null;
}

const ratingOf = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function labelOf(def: FormDefinition, source: RatingSummarySource): Map<string, string> {
  const fields: readonly FieldDefinition[] = source.section
    ? (def.sections.find((s) => s.key === source.section)?.fields ?? [])
    : def.sections.flatMap((s) => s.fields);
  return new Map(fields.map((f) => [f.key, f.label]));
}

/** The labels of the items a source rates with one of the row's values, in form order. */
function itemsOf(
  def: FormDefinition,
  response: FormResponse,
  row: RatingSummaryRow,
  source: RatingSummarySource,
) {
  const labels = labelOf(def, source);
  const hit = (v: unknown) => {
    const n = ratingOf(v);
    return n !== null && row.values.includes(n);
  };
  if (!source.section)
    return source.fields
      .filter((k) => hit(response[k]))
      .map((k) => `${labels.get(k) ?? k}${source.suffix ?? ''}`);
  return gridRows(response[source.section]).flatMap((entry, i) =>
    source.fields
      .filter((k) => hit(entry[k]))
      .map((k) => `${labels.get(k) ?? k}${(source.suffix ?? '').replace('{n}', String(i + 1))}`),
  );
}

function ruleValues(def: FormDefinition, response: FormResponse, counts: Record<string, number>) {
  const rule = def.ratingSummary?.rule;
  if (!rule) return null;
  let out: Readonly<Record<string, unknown>> = {};
  if (rule.resolved)
    try {
      out = evaluate(rule.resolved, counts).outputs[0] ?? {};
    } catch {
      out = {};
    }
  const values = rule.outputs.map((o) => {
    const entered = response[o.manual];
    const manual = typeof entered === 'string' && entered !== '';
    const computed = out[o.key];
    const value = manual
      ? (entered as string)
      : computed === undefined || computed === null
        ? null
        : String(computed);
    return { key: o.key, label: o.label, codeTable: o.codeTable, value, manual };
  });
  return { label: rule.label, values };
}

/**
 * Increment 212: the summary of the rated answers the form's `ratingSummary` describes — each row
 * lists the items rated with one of its values (a repeating section's entries labelled with the
 * row's suffix), the actionable counts, and the rule box (each value entered by hand, else worked
 * out by the attached decision table from the row counts). Null when the form has no summary.
 */
export function ratingSummary(def: FormDefinition, response: FormResponse): RatingSummary | null {
  const config = def.ratingSummary;
  if (!config) return null;
  const lines = config.rows.map((row) => ({
    key: row.key,
    label: row.label,
    group: row.group,
    items: row.sources.flatMap((s) => itemsOf(def, response, row, s)),
  }));
  const counts: Record<string, number> = Object.fromEntries(lines.map((l) => [l.key, l.items.length]));
  const total = (kind: 'action' | 'immediate') =>
    config.rows.filter((r) => r.actionable === kind).reduce((n, r) => n + (counts[r.key] ?? 0), 0);
  return {
    lines,
    counts,
    actionable: { action: total('action'), immediate: total('immediate') },
    rule: ruleValues(def, response, counts),
  };
}
