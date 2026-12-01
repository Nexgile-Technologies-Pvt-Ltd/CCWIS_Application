import { gridRows } from './grid.js';
import { formFields } from './repeat.js';
import type { FormDefinition, FormResponse } from './types.js';

/**
 * Increment 147 (CJAMS SAFE-C child grid): the people a response is about — the distinct values of
 * every grid column marked `subject`, in row order. Empty when the form has no such column.
 */
export function subjectIds(def: FormDefinition, response: FormResponse): string[] {
  const out: string[] = [];
  for (const field of formFields(def)) {
    if (field.type !== 'grid') continue;
    const columns = (field.columns ?? []).filter((c) => c.subject).map((c) => c.key);
    if (!columns.length) continue;
    for (const row of gridRows(response[field.key]))
      for (const c of columns) {
        const v = row[c];
        if (typeof v === 'string' && v && !out.includes(v)) out.push(v);
      }
  }
  return out;
}
