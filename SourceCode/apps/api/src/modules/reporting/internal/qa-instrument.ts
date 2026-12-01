import type { FieldDefinition, FormDefinition, FormResponse } from '@ccwis/engine-forms';
import { type DecisionTable, evaluate } from '@ccwis/engine-rules';

/**
 * QA review instruments (increment 163): an instrument is a form whose rated items are the fields on
 * the `qa-rating` scale; the section holding an item is its outcome. Pure functions: which items
 * apply to a case (decision table `reporting.qa-item-applicability`), the item ratings of a response
 * and their roll-up to outcome ratings (decision table `reporting.qa-outcome-rollup`).
 */
export const RATING_TABLE = 'qa-rating';
export const STRENGTH = 'strength';
export const NEEDS_IMPROVEMENT = 'needs-improvement';
export const NOT_APPLICABLE = 'not-applicable';

export interface InstrumentItem {
  readonly key: string;
  readonly label: string;
  readonly outcome: string;
  readonly outcomeLabel: string;
}
export interface Applicability {
  readonly applicable: boolean;
  readonly reason: string;
}
export interface ItemRating extends Applicability {
  readonly rating: string;
  readonly outcome: string;
}
export interface OutcomeRating {
  readonly rating: string;
  /** Items that apply and that the reviewer did not rate "not applicable". */
  readonly applicable: number;
  readonly strengths: number;
  readonly needsImprovement: number;
}
export interface CaseFacts {
  readonly fosterCare: boolean;
  readonly caseType: string;
}

const isItem = (f: FieldDefinition) =>
  f.codeTable === RATING_TABLE && (f.type === 'radio' || f.type === 'select');

/** The rated items of an instrument, in order, with their outcome (section). */
export function instrumentItems(form: FormDefinition): InstrumentItem[] {
  return form.sections.flatMap((s) =>
    s.fields
      .filter(isItem)
      .map((f) => ({ key: f.key, label: f.label, outcome: s.key, outcomeLabel: s.label })),
  );
}

/** The outcomes of an instrument: the sections with at least one rated item. */
export function instrumentOutcomes(form: FormDefinition): { key: string; label: string }[] {
  return form.sections.filter((s) => s.fields.some(isItem)).map((s) => ({ key: s.key, label: s.label }));
}

/** Which items apply to a case; an item the table leaves out applies. */
export function applicabilityOf(
  table: DecisionTable,
  instrument: string,
  form: FormDefinition,
  facts: CaseFacts,
): Record<string, Applicability> {
  const out: Record<string, Applicability> = {};
  for (const i of instrumentItems(form)) {
    const hit = evaluate(table, { instrument, item: i.key, ...facts }).outputs[0];
    out[i.key] = { applicable: hit?.['applicable'] !== false, reason: String(hit?.['reason'] ?? '') };
  }
  return out;
}

/**
 * The instrument as the reviewer completes it for one case: an item that does not apply becomes a
 * note saying so (with the reason), and the fields that depend on it (its rationale) are left out.
 */
export function forCase(
  form: FormDefinition,
  applicability: Readonly<Record<string, Applicability>>,
): FormDefinition {
  const off = (key: string) => applicability[key]?.applicable === false;
  const dependsOnOff = (f: FieldDefinition) =>
    !!f.visibleWhen && 'field' in f.visibleWhen && off(f.visibleWhen.field);
  return {
    ...form,
    sections: form.sections.map((s) => ({
      ...s,
      fields: s.fields
        .filter((f) => !dependsOnOff(f))
        .map((f) =>
          isItem(f) && off(f.key)
            ? {
                key: f.key,
                label: f.label,
                type: 'guidance' as const,
                text: `Not applicable. ${applicability[f.key]?.reason ?? ''}`.trim(),
              }
            : f,
        ),
    })),
  };
}

/** Each item's rating: an item that does not apply is "not applicable" whatever was answered. */
export function itemRatings(
  form: FormDefinition,
  applicability: Readonly<Record<string, Applicability>>,
  answers: FormResponse,
): Record<string, ItemRating> {
  const out: Record<string, ItemRating> = {};
  for (const i of instrumentItems(form)) {
    const a = applicability[i.key] ?? { applicable: true, reason: '' };
    const answer = answers[i.key];
    out[i.key] = {
      ...a,
      outcome: i.outcome,
      rating: a.applicable && typeof answer === 'string' && answer ? answer : NOT_APPLICABLE,
    };
  }
  return out;
}

/** The outcome ratings: counts of the outcome's rated items, then the roll-up table (FIRST hit). */
export function rollUp(
  table: DecisionTable,
  instrument: string,
  form: FormDefinition,
  ratings: Readonly<Record<string, ItemRating>>,
): Record<string, OutcomeRating> {
  const out: Record<string, OutcomeRating> = {};
  for (const o of instrumentOutcomes(form)) {
    const rated = Object.values(ratings).filter((r) => r.outcome === o.key && r.rating !== NOT_APPLICABLE);
    const counts = {
      applicable: rated.length,
      strengths: rated.filter((r) => r.rating === STRENGTH).length,
      needsImprovement: rated.filter((r) => r.rating === NEEDS_IMPROVEMENT).length,
    };
    const hit = evaluate(table, { instrument, outcome: o.key, ...counts }).outputs[0];
    out[o.key] = { ...counts, rating: String(hit?.['rating'] ?? NOT_APPLICABLE) };
  }
  return out;
}

/**
 * A seed for the sample from the cycle's id (FNV-1a, 31 bits, never 0): the same cycle always draws
 * the same sample, independent of the clock, and the seed is recorded with the cycle (FR6.5).
 */
export function seedFrom(id: string): number {
  let h = 0x811c9dc5;
  for (const ch of id) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 1 || 1;
}
