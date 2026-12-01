import type { FieldDefinition, FormDefinition, FormResponse } from '@ccwis/engine-forms';
import { PRODUCT_DEFAULTS } from '@ccwis/model';

/**
 * Increment 212: a complete synthetic response to an instrument form — every rating 0 (strength rows
 * keep their default 3, with a comment), the first option of each code table, the given people for
 * person pickers, one entry per per-person section and one row per required grid. Synthetic only.
 */
export const SIGNATURE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const codes = new Map(PRODUCT_DEFAULTS.codeTables.map((t) => [t.key, t.values.map((v) => v.key)]));
type Value = FormResponse[string];

export function instrumentAnswers(
  def: FormDefinition,
  people: Readonly<Record<string, string>>,
): Record<string, Value> {
  const pick = (list: string) => people[list] ?? null;
  const value = (f: FieldDefinition): Value => {
    if (f.type === 'rating') return f.default ?? 0;
    if (f.optionsFrom) return pick(f.optionsFrom);
    if (f.codeTable) return codes.get(f.codeTable)?.[0] ?? null;
    const fixed: Partial<Record<FieldDefinition['type'], Value>> = {
      date: '2026-11-04',
      datetime: '2026-11-04T10:00',
      signature: SIGNATURE,
      checkbox: false,
      phone: '555-0100',
      currency: 0,
      number: 0,
    };
    return fixed[f.type] ?? 'SYN answer';
  };
  const filled = (list: readonly FieldDefinition[]) =>
    Object.fromEntries(
      list
        .filter((f) => !['guidance', 'decision', 'grid'].includes(f.type) && !f.readOnly && !f.fillFrom)
        .filter((f) => f.optionsFrom !== 'case.documents')
        .map((f) => [f.key, value(f)]),
    );
  const out: Record<string, Value> = {};
  for (const s of def.sections) {
    if (s.repeat) {
      out[s.key] = [{ person: pick(s.repeat.persons), ...filled(s.fields) }] as never;
      continue;
    }
    Object.assign(out, filled(s.fields));
    for (const g of s.fields.filter((f) => f.type === 'grid' && f.minRows))
      out[g.key] = [filled(g.columns ?? [])] as never;
  }
  return out;
}
