import type { FieldValue, FormDefinition, FormResponse } from './types.js';

/**
 * Increment 181 (video re-check B:70/131/150/168): a multi-select answer is always a list. Storage
 * keeps one row per value, so a list of one value used to come back as a plain string, and the
 * reopened draft then failed "must be a list of options". The field type decides the shape: a
 * `multiselect` answer that is a single string becomes a list of that string. Other answers are
 * returned unchanged.
 */
export function normaliseResponse(def: FormDefinition, response: FormResponse): FormResponse {
  let out: Record<string, FieldValue | undefined> | null = null;
  for (const field of def.sections.flatMap((s) => s.fields)) {
    if (field.type !== 'multiselect') continue;
    const value = response[field.key];
    if (typeof value !== 'string' || value === '') continue;
    out ??= { ...response };
    out[field.key] = [value];
  }
  return out ?? response;
}

/**
 * Increment 181 (video re-check B:157): every code table a form uses, its grids' select columns
 * included (the MFIRA member grid's Primary Caregiver), so a host loads them all.
 */
export function codeTables(def: FormDefinition): string[] {
  const out = new Set<string>();
  for (const field of def.sections.flatMap((s) => s.fields))
    for (const f of [field, ...(field.columns ?? [])]) if (f.codeTable) out.add(f.codeTable);
  return [...out];
}
