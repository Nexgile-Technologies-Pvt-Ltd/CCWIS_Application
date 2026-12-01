import { ValidationError } from '@ccwis/contracts';
import { type FormResponse, validateResponse } from '@ccwis/engine-forms';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { CodeTableReader } from '../../config/config.api.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';

/**
 * Validates answers against the current form version with the engine the browser runs (PR9).
 * Increment 174: grid columns' code tables count too, and `people` answers fields that pick the
 * record's people (`optionsFrom`, e.g. `case.persons`).
 * Increment 235: `draft` saves answers without the required checks (answers given must be valid).
 */
export async function validatedForm(
  tx: Tx,
  defs: DefinitionReader,
  codes: CodeTableReader,
  formKey: string,
  answers: FormResponse,
  people: Readonly<Record<string, readonly string[]>> = {},
  opts: { readonly draft?: boolean } = {},
) {
  const form = await defs.form(tx, formKey);
  const options = new Map<string, string[]>(Object.entries(people).map(([k, v]) => [k, [...v]]));
  for (const f of form.definition.sections.flatMap((s) =>
    s.fields.flatMap((x) => [x, ...(x.columns ?? [])]),
  )) {
    if (f.codeTable && !options.has(f.codeTable)) options.set(f.codeTable, await codes.keys(tx, f.codeTable));
  }
  const problems = validateResponse(form.definition, answers, (t) => options.get(t) ?? []).filter(
    (p) => !opts.draft || p.code !== 'REQUIRED',
  );
  if (problems.length) throw new ValidationError('Check the highlighted answers.', problems);
  return form;
}
